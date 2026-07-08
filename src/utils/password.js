// FILE: src/utils/password.js
const bcrypt = require('bcrypt');
const crypto = require('crypto');

const SALT_ROUNDS = 10;
const PIN_REGEX = /^\d{4,6}$/;

async function hashPin(pin) {
  return bcrypt.hash(pin, SALT_ROUNDS);
}

async function comparePin(pin, hash) {
  return bcrypt.compare(pin, hash);
}

function isValidPinFormat(pin) {
  return typeof pin === 'string' && PIN_REGEX.test(pin);
}

// Weak-PIN policy: reject obvious sequences/repeats in addition to format.
function isWeakPin(pin) {
  if (!isValidPinFormat(pin)) return true;
  const allSameDigit = /^(\d)\1+$/.test(pin);
  const ascending = '0123456789'.includes(pin);
  const descending = '9876543210'.includes(pin);
  return allSameDigit || ascending || descending;
}

function generateTemporaryPin() {
  // 4-digit temporary PIN, cryptographically random, zero-padded.
  const n = crypto.randomInt(0, 10000);
  return String(n).padStart(4, '0');
}

module.exports = {
  hashPin,
  comparePin,
  isValidPinFormat,
  isWeakPin,
  generateTemporaryPin,
};
