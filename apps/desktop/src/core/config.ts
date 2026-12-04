export type Config = {
  mailUrl: string;
  bankUrl: string;
  clockUrl: string | null;
  linkMapUrl: string | null;
  documentsDir: string;
  modelUrl: string;
  apiKey: string;
  dataDir: string;
};

export function loadConfig(env: Record<string, string | undefined>): Config {
  const need = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value.replace(/\/+$/, '');
  };
  const optional = (name: string) => env[name]?.replace(/\/+$/, '') || null;
  return {
    mailUrl: need('MAIL_URL'),
    bankUrl: need('BANK_URL'),
    clockUrl: optional('CLOCK_URL'),
    linkMapUrl: optional('LINK_MAP_URL'),
    documentsDir: need('DOCUMENTS_DIR'),
    modelUrl: need('MODEL_URL'),
    apiKey: env.BASECOMPUTE_API_KEY ?? '',
    dataDir: need('DATA_DIR'),
  };
}
