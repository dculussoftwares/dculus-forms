import './webhook/index.js';
import './email/index.js';
import './google-sheets/index.js';
import './microsoft-sheets/index.js';

import { initializePdfGeneratorAutoRun } from './core/pdfGeneratorAutoRun.js';
import { logger } from '../lib/logger.js';

export const initializePluginSystem = (): void => {
  logger.info('[Plugin System] Initializing...');
  initializePdfGeneratorAutoRun();
  logger.info('[Plugin System] Initialized');
};
