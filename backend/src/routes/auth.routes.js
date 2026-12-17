const express = require('express');
const { login, register, logout } = require('../controllers/auth.controller');
const { authRequired } = require('../middleware/auth.middleware');
const { forgotPassword,resetPassword } = require('../controllers/passwordReset.controller');
const { recoveryLimit,recoveryEmail } = require('../middleware/passwordRecovery.middleware');

const router = express.Router();

router.post('/login', login);
router.post('/register', register);
router.post('/logout', authRequired, logout);
router.post('/forgot-password', recoveryLimit, recoveryEmail, forgotPassword);
router.post('/reset-password', recoveryLimit, resetPassword);

module.exports = router;
