// Prisma CLI uses JDBC-style SQL Server URLs, not WHATWG URLs.
// Accept the same SQL login and dbo schema for the CLI, runtime and test harness.
export function parseSqlServerUrl(value: string, production = false) {
  const host = /^sqlserver:\/\/([\w.-]+)(?::(\d{1,5}))?;/.exec(value);
  const port = Number(host?.[2] ?? 1433);
  if (!host?.[1] || port < 1 || port > 65535) return;

  const params = new Map<string, string>();
  const property =
    /(database|user|password|encrypt|trustServerCertificate|schema)=(?:\{([^{}\r\n]+)\}|([^;{}\r\n]+))(?:;|$)/y;
  property.lastIndex = host[0].length;
  while (property.lastIndex < value.length) {
    const entry = property.exec(value);
    if (!entry?.[1] || params.has(entry[1])) return;
    const field = entry[2] ?? entry[3]?.trim();
    if (!field) return;
    params.set(entry[1], field);
  }

  const database = params.get('database');
  const user = params.get('user');
  const password = params.get('password');
  const encrypt = params.get('encrypt') ?? 'true';
  const trust = params.get('trustServerCertificate') ?? 'false';
  if (!database || !user || !password || (params.get('schema') ?? 'dbo') !== 'dbo') return;
  if (![encrypt, trust].every((flag) => flag === 'true' || flag === 'false')) return;
  if (production && (encrypt !== 'true' || trust !== 'false')) return;

  return {
    server: host[1],
    port,
    database,
    user,
    password,
    options: { encrypt: encrypt === 'true', trustServerCertificate: trust === 'true' },
  };
}
