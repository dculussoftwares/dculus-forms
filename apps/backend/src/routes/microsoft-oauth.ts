import express, { Router } from 'express';
import { beginConnection, completeConnection } from '../services/connectionOAuthFlow.js';

const router: Router = express.Router();

router.get('/integrations/microsoft/auth', (req, res) => beginConnection('microsoft', req, res));
router.get('/integrations/microsoft/callback', (req, res) => completeConnection('microsoft', req, res));

export { router as microsoftOAuthRouter };
