import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../generated/prisma/client';
import { ENVIRONMENTS } from '../../../utils/environments';
import { getParameter, getSecuredStringParameter } from '../../../utils/parameterStore';

const environment = process.env.ENVIRONMENT;
const databaseNameId = process.env.SSM_DATABASE_NAME_ID || '';
const databaseDomainId = process.env.SSM_DATABASE_DOMAIN_ID || '';
const databasePasswordId = process.env.SSM_DATABASE_PASSWORD_ID || '';

let databaseName: string | null = null;
let databaseDomain: string | null = null;
let databasePassword: string | null = null;

export class DatabaseClient {
  public static async build(): Promise<PrismaClient> {
    let DATABASE_URL: string;
    const isLocalDatabaseConnection = environment === ENVIRONMENTS.local;
    if (isLocalDatabaseConnection) {
      DATABASE_URL = 'postgresql://root:root@host.docker.internal:5432/test_db?schema=public';
    } else {
      if (!databaseName || !databaseDomain || !databasePassword) {
        [databaseName, databaseDomain, databasePassword] = await Promise.all([
          getParameter(databaseNameId),
          getParameter(databaseDomainId),
          getSecuredStringParameter(databasePasswordId),
        ]);
      }

      DATABASE_URL = `postgresql://${databaseName}:${databasePassword}@${databaseDomain}:5432/${databaseName}?schema=public`;
    }
    const adapter = new PrismaPg({
      connectionString: DATABASE_URL,
      ssl: isLocalDatabaseConnection ? false : { rejectUnauthorized: false },
    });
    return new PrismaClient({ adapter });
  }
}
