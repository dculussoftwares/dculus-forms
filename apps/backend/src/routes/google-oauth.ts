import express, { Router } from 'express';
import { beginConnection, completeConnection } from '../services/connectionOAuthFlow.js';

const router: Router = express.Router();

router.get('/integrations/google/auth', (req, res) => beginConnection('google', req, res));
router.get('/integrations/google/callback', (req, res) => completeConnection('google', req, res));

export { router as googleOAuthRouter };
