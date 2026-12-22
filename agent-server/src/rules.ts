const KEYWORDS: readonly string[] = [
  'seguridad', 'security', 'permiso', 'permisos', 'permission', 'permissions', 'contrasena', 'contrasenas',
  'password', 'passwords', 'credencial', 'credenciales', 'credential', 'credentials', 'token', 'tokens',
  'autenticacion', 'authentication', 'login', 'arquitectura', 'architecture', 'migracion', 'migraciones',
  'migration', 'migrations', 'refactor', 'refactorizar', 'refactorizacion', 'refactoring',
];
const KEYWORD_SET = new Set(KEYWORDS);

export function needsOpus(task: string): boolean {
  const normalized = task.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return normalized.split(/[^a-z0-9]+/).some((word) => KEYWORD_SET.has(word));
}
