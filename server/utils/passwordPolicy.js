/**
 * Password Policy Validator
 * Minimum 8 characters, maximum 72 characters (bcrypt limit),
 * requiring lowercase, uppercase, and numeric characters.
 * Prohibits common, compromised, and predictable dictionary passwords.
 */

const COMMON_BLOCKLIST = [
  'password12345678',
  'password123456789',
  'admin12345678901',
  'administrator12',
  'santosjayaabadi1',
  'traceabilitysja',
  '123456789012345',
  'qwertyuiopasdfg',
  'kopikapalsapi123',
  'produksi1234567',
];

function validatePasswordPolicy(password, username = '') {
  if (!password || typeof password !== 'string') {
    return { valid: false, error: 'Password wajib diisi.' };
  }

  if (password.length < 8) {
    return {
      valid: false,
      error: 'Password minimal 8 karakter.',
    };
  }

  if (password.length > 72) {
    return { valid: false, error: 'Password maksimal 72 karakter.' };
  }

  if (!/[a-z]/.test(password)) {
    return { valid: false, error: 'Password harus mengandung huruf kecil (a-z).' };
  }

  if (!/[A-Z]/.test(password)) {
    return { valid: false, error: 'Password harus mengandung huruf besar (A-Z).' };
  }

  if (!/[0-9]/.test(password)) {
    return { valid: false, error: 'Password harus mengandung angka (0-9).' };
  }

  const normalized = password.toLowerCase();

  // Check username containment
  if (username && username.length >= 3 && normalized.includes(username.toLowerCase())) {
    return {
      valid: false,
      error: 'Password tidak boleh mengandung nama pengguna (username).',
    };
  }

  // Check blocklist
  for (const blocked of COMMON_BLOCKLIST) {
    if (normalized.includes(blocked)) {
      return {
        valid: false,
        error: 'Password terlalu umum atau mudah ditebak. Gunakan kombinasi kata sandi unik.',
      };
    }
  }

  // Check repetitive single characters (e.g. 'aaaaaaaa')
  if (/^(.)\1+$/.test(password)) {
    return {
      valid: false,
      error: 'Password tidak boleh terdiri dari satu karakter yang berulang.',
    };
  }

  return { valid: true, error: null };
}

module.exports = {
  validatePasswordPolicy,
  COMMON_BLOCKLIST,
};
