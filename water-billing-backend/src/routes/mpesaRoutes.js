import express from 'express';
import { handleMpesaCallback } from '../controllers/webhookController.js';
import { mpesaCallbackAuthentication } from '../middleware/security.js';

const router = express.Router();

router.post('/server-callback', mpesaCallbackAuthentication, handleMpesaCallback);

export default router;