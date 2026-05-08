import "dotenv/config";
import { migrate } from "./database/schema";
import { startScheduler, triggerImmediateCollect } from "./scheduler/cron";
import { startCollectWorker } from "./queue/workers/collect.worker";
import { startPublishWorker } from "./queue/workers/publish.worker";
import { setupBotCommands } from "./telegram/publisher";
import { printDashboard } from "./metrics/tracker";
import { isAllQueuesIdle } from "./queue/queues";
import { logger } from "./utils/logger";

const RUN_ONCE = process.env.RUN_ONCE === "true";

async function waitUntilQueuesDrained(timeoutMs = 85 * 60 * 1000) {
  const started = Date.now();
  await sleep(2000);
  while (Date.now() - started < timeoutMs) {
    if (isAllQueuesIdle()) {
      await sleep(5000);
      if (isAllQueuesIdle()) return;
    }
    await sleep(2000);
  }
  logger.warn(`[Boot] Timeout aguardando filas (${timeoutMs / 60000} min). Encerrando assim mesmo.`);
}

function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

async function bootstrap() {
  logger.info(`🚀 Iniciando Anime Deals Bot... (mode: ${RUN_ONCE ? "run-once" : "long-running"})`);
  logger.info(`   Ambiente: ${process.env.NODE_ENV ?? "development"}`);
  logger.info(`   Canais: ${process.env.TELEGRAM_CHANNEL_IDS ?? "(não configurado)"}`);

  // 1. Banco de dados
  await migrate();

  // 2. Workers de fila
  startCollectWorker();
  startPublishWorker();

  // 3. Scheduler — desabilitado em run-once (cron externo dispara o processo)
  if (!RUN_ONCE && process.env.SCHEDULER_ENABLED !== "false") {
    startScheduler();
  } else {
    logger.info("[Boot] Scheduler interno desabilitado.");
  }

  // 4. Comandos do bot — só faz sentido em modo long-running
  if (!RUN_ONCE) {
    try {
      setupBotCommands();
    } catch (err) {
      logger.warn("[Boot] Comandos do bot não iniciados:", err);
    }
  }

  // 5. Dashboard
  await printDashboard();

  // 6. Coleta imediata
  if (RUN_ONCE || process.env.COLLECT_ON_START === "true") {
    logger.info("[Boot] Disparando coleta imediata...");
    await triggerImmediateCollect("all");
  }

  if (RUN_ONCE) {
    logger.info("[Boot] Modo run-once: aguardando filas esvaziarem...");
    await waitUntilQueuesDrained();
    logger.info("✅ Run-once concluído. Encerrando.");
    process.exit(0);
  }

  logger.info("✅ Bot rodando! Aguardando jobs...");

  process.on("SIGINT", () => { logger.info("🛑 Encerrando..."); process.exit(0); });
  process.on("SIGTERM", () => { logger.info("🛑 Encerrando..."); process.exit(0); });
  process.on("uncaughtException", (err) => logger.error("UNCAUGHT:", err));
  process.on("unhandledRejection", (r) => logger.error("UNHANDLED:", r));
}

bootstrap().catch((err) => {
  console.error("Falha fatal:", err);
  process.exit(1);
});
