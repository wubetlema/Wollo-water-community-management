require('dotenv').config();
const bcrypt = require('bcryptjs');
const readline = require('readline');
const { sequelize, User } = require('../models');

function ask(question, hidden = false) {
  if (hidden && process.stdin.isTTY && process.stdin.setRawMode) {
    return new Promise((resolve, reject) => {
      const input = process.stdin;
      let value = '';
      process.stdout.write(question);
      input.setRawMode(true);
      input.resume();
      input.setEncoding('utf8');
      const cleanup = () => { input.setRawMode(false); input.pause(); input.removeListener('data', onData); };
      const onData = key => {
        if (key === '\u0003') { cleanup(); reject(new Error('Cancelled.')); return; }
        if (key === '\r' || key === '\n') { cleanup(); process.stdout.write('\n'); resolve(value); return; }
        if (key === '\u007f' || key === '\b') { value = value.slice(0, -1); return; }
        if (key >= ' ') value += key;
      };
      input.on('data', onData);
    });
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, answer => { rl.close(); resolve(answer); }));
}

(async () => {
  try {
    await sequelize.authenticate();
    const email = (await ask('Admin email [admin@wollowater.local]: ')).trim() || 'admin@wollowater.local';
    const password = await ask('New admin password (12+ characters): ', true);
    if (password.length < 12) throw new Error('Password must be at least 12 characters.');
    const admin = await User.findOne({ where: { email, role: 'ADMIN' } });
    if (!admin) throw new Error(`No administrator account found for ${email}.`);
    admin.passwordHash = await bcrypt.hash(password, 12);
    admin.failedLoginAttempts = 0;
    admin.lockedUntil = null;
    await admin.save();
    console.log(`Password changed for ${email}.`);
    if (!admin.active || admin.approvalStatus !== 'APPROVED') {
      console.log(`Account access is still disabled (active=${admin.active}, approvalStatus=${admin.approvalStatus}). Contact another administrator to restore access.`);
    } else {
      console.log('Account lockout was cleared.');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
