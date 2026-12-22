import { describe, expect, it } from 'vitest';
import { needsOpus } from '../src/rules.ts';

const RULE_WORDS = [
  'seguridad', 'security', 'permiso', 'permisos', 'permission', 'permissions', 'contrasena', 'contrasenas',
  'password', 'passwords', 'credencial', 'credenciales', 'credential', 'credentials', 'token', 'tokens',
  'autenticacion', 'authentication', 'login', 'arquitectura', 'architecture', 'migracion', 'migraciones',
  'migration', 'migrations', 'refactor', 'refactorizar', 'refactorizacion', 'refactoring',
];
describe('needsOpus', () => {
  it.each(RULE_WORDS)('matches the rule word %s', (word) => expect(needsOpus(`Revisa ${word}`)).toBe(true));
  it('matches a Spanish word with an accent', () => expect(needsOpus('Revisa la autenticación')).toBe(true));
  it('matches a word in upper case', () => expect(needsOpus('REFACTOR the module')).toBe(true));
  it('ignores a task without rule words', () => expect(needsOpus('Cambia el color del botón')).toBe(false));
  it('does not match a word that only contains a rule word', () => expect(needsOpus('tokenizer')).toBe(false));
});
