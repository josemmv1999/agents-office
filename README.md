# agent-office

La oficina virtual de mis agentes de Claude Code: una web en pixel art donde cada proyecto es una planta, cada carpeta una sala y cada agente un muñeco en su mesa que muestra lo que está haciendo (trabajando, esperándome, terminado, falló o parado).

Se abre desde el móvil o el ordenador, también desde fuera de casa, a través de Tailscale. Si el PC está dormido, la oficina se ve a oscuras y se puede despertar con Wake-on-LAN.

## Estado

En definición. Todavía no hay código: la fase 1 ("Ver") está especificada y diseñada, y se implementa en 8 PRs.

## Cómo está montado

```
Móvil/portátil ──Tailscale──▶ Raspberry · gateway ──Tailscale──▶ PC · agent-server ──▶ claude CLI
                                      │                               ▲
                                      └──── Wake-on-LAN por cable ────┘
```

| Carpeta | Qué es |
| --- | --- |
| `web/` | Angular 22: la oficina |
| `gateway/` | Node + TypeScript en la Raspberry: sirve la web, despierta el PC y le reenvía las peticiones |
| `agent-server/` | Node + TypeScript en el PC (Windows): lee los agentes del CLI de Claude Code |
| `shared/` | Tipos del contrato entre las tres partes |
| `design/` | Kit de diseño: sprites, tema y reglas visuales |
| `docs/` | Especificaciones |

## Documentación

- [`docs/spec-fase-1.md`](docs/spec-fase-1.md): especificación de la fase 1 y reparto en PRs.
- [`design/README.md`](design/README.md): kit de diseño.

## Fases

1. **Ver:** salas y agentes con su estado; saber si el PC está dormido y despertarlo.
2. **Mandar:** lanzar un agente en una sala; el jefe de planta sugiere el modelo.
3. **Crear:** nuevo proyecto con su carpeta, repositorio y sala.
4. **Conversar:** leer lo que responde un agente y contestarle.
5. **Avisar:** resumen diario por correo y avisos de bloqueos.
