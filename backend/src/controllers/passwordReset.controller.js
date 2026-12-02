const resetService = require('../services/passwordReset.service');

async function forgotPassword(req,res) {
  try { return res.json(resetService.requestReset(req.recoveryEmail)); }
  catch (error) { return res.status(error.status || 500).json({message:error.status ? error.message : 'Không thể xử lý yêu cầu.'}); }
}
async function resetPassword(req,res) {
  try { return res.json(await resetService.reset(req.body?.token,req.body?.password)); }
  catch (error) { return res.status(error.status || 500).json({message:error.status ? error.message : 'Không thể đặt lại mật khẩu.'}); }
}
module.exports = { forgotPassword,resetPassword };
