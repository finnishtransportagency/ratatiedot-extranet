import JWT, { JwtPayload } from 'jsonwebtoken';
import Axios from 'axios';
import { log } from './logger.js';
import { createPublicKey, JsonWebKeyInput } from 'crypto';

function jwkToPem(webKey: NonNullable<JsonWebKeyInput['key']>) {
  const pubKey = createPublicKey({
    key: webKey,
    format: 'jwk',
  });

  return pubKey.export({ format: 'pem', type: 'spki' }).toString();
}

let cachedKeys: Record<string, string>;

const MAX_RETRIES = 1;

// Fetch JWK's from Cognito or cache
const getPublicKeys = async (issuerUrl: string) => {
  //if (!cachedKeys) {
  cachedKeys = {};
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const publicKeys = await Axios.get(issuerUrl + '/.well-known/jwks.json');
      for (const key of publicKeys.data.keys) {
        cachedKeys[key.kid] = jwkToPem(key);
      }
      return cachedKeys;
    } catch (err: unknown) {
      const errorCode = (err as { code?: string })?.code;
      const isTransient = ['EPIPE', 'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED'].includes(errorCode ?? '');
      if (attempt < MAX_RETRIES && isTransient) {
        log.warn(`JWKS fetch failed with ${errorCode}, retrying (attempt ${attempt + 1}/${MAX_RETRIES})`);
        continue;
      }
      throw err;
    }
  }
  throw new Error('Failed to fetch JWKS public keys');
  /*  } else {
    return cachedKeys;
  } */
};

const validateJwtToken = async (
  token: string | undefined,
  dataToken: string | undefined,
  issuers: string[],
): Promise<JwtPayload | undefined> => {
  if (!token) {
    log.error('IAM JWT Token missing');
    return;
  }
  if (!dataToken) {
    log.error('IAM JWT Data Token missing');
    return;
  }
  // Split token into parts
  const tokenParts = token.split('.');
  if (tokenParts.length < 2) {
    log.error('Invalid token');
    return;
  }

  // Parse header & payload from token parts
  const tokenHeader = JSON.parse(Buffer.from(tokenParts[0], 'base64').toString('utf-8'));
  const tokenPayload = JSON.parse(Buffer.from(tokenParts[1], 'base64').toString('utf-8'));

  // Fetch public keys from Cognito
  const publicKeys = await getPublicKeys(tokenPayload.iss);
  const publicKey = publicKeys[tokenHeader.kid];
  if (!publicKey) {
    log.error('Public key not found');
    return;
  }

  if (!issuers.includes(tokenPayload.iss)) {
    log.error('Invalid issuer');
    return;
  }

  // Verify token
  const result = JWT.verify(token, publicKey, { issuer: tokenPayload.iss }) as JwtPayload;
  if (!result) {
    log.error('Failed to verify JWT');
    return;
  }

  // Check use access
  if (result.token_use !== 'access') {
    log.error('Invalid token use');
    return;
  }

  // Return decoded data token
  return JWT.decode(dataToken.replace(/=/g, '')) as JwtPayload;
};

export { validateJwtToken };
