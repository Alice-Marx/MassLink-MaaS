import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { databaseFile, error, get } from './store.js';

let memoryKey;
const keyPath = process.env.MASSLINK_KEY_FILE || databaseFile + '.key';

function masterKey(create) {
  if (databaseFile === ':memory:') return memoryKey ??= randomBytes(32);
  try {
    const key = readFileSync(keyPath);
    if (key.length !== 32) throw error('凭据主密钥文件无效，请恢复原文件', 409);
    return key;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    if (!create || get('SELECT provider FROM provider_auth WHERE payload IS NOT NULL LIMIT 1')) {
      throw error('凭据主密钥文件丢失，请恢复原文件', 409);
    }
    const key = randomBytes(32);
    try {
      writeFileSync(keyPath, key, { flag: 'wx', mode: 0o600 });
      return key;
    } catch (conflict) {
      if (conflict.code === 'EEXIST') return masterKey(false);
      throw conflict;
    }
  }
}

export function encryptCredential(id, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey(true), iv);
  cipher.setAAD(Buffer.from(id));
  const payload = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), payload]);
}

export function readCredential(provider) {
  if (provider.credential) {
    const value = process.env[provider.credential];
    if (!value) throw error('凭据环境变量 ' + provider.credential + ' 未设置。可以编辑服务并直接输入 API Key。', 409);
    return value;
  }
  if (!provider.has_key) return '';
  const envelope = Buffer.from(get('SELECT payload FROM provider_auth WHERE provider=?', provider.id).payload);
  const decipher = createDecipheriv('aes-256-gcm', masterKey(false), envelope.subarray(0, 12));
  decipher.setAuthTag(envelope.subarray(12, 28));
  decipher.setAAD(Buffer.from(provider.id));
  try {
    return Buffer.concat([decipher.update(envelope.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    throw error('无法解密此服务的凭据，请恢复原密钥文件', 409);
  }
}
