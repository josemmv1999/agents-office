export const TRANSLATIONS = {
  es: {
    app: {
      title: 'agent-office',
    },
    office: {
      floor: 'Planta',
      floors: 'Plantas',
      elevator: 'Ascensor',
      today: '{{floor}}, hoy:',
      building: {
        roofAria: 'Azotea con depósito, aire acondicionado y antena',
        lobbyAria: 'Portería con el portero despierto',
        lobbyNightAria: 'Portería a oscuras con el portero dormido',
        lobbyPlate: 'portería',
      },
      boss: {
        sign: 'Despacho',
        plate: 'jefe',
        state: 'jefe de planta · libre',
        aria: 'Jefe de planta en su despacho acristalado, libre',
      },
      deskAria: '{{name}}, {{engine}}, {{state}}',
      pc: {
        on: 'PC encendido',
        off: 'PC dormido',
        waking: 'Despertando',
        unknown: 'Comprobando',
      },
      dark: {
        label: 'Aviso',
        sceneAria: 'Oficina a oscuras con los monitores apagados',
        sleeping: {
          title: 'El PC está dormido',
          body: 'Los agentes que estaban trabajando siguen en pausa y continúan al despertar.',
        },
        waking: {
          title: 'Despertando el PC',
          body: 'Paquete enviado. Suele tardar menos de un minuto en responder.',
        },
        error: {
          title: 'No se ha podido despertar el PC',
          body: 'La Raspberry no ha podido enviar el paquete. Inténtalo de nuevo.',
        },
        wake: 'Despertar el PC',
        wakingButton: 'Despertando',
        note: 'Lo envía la Raspberry por cable. Probado desde suspensión; desde apagado, todavía no.',
      },
    },
    engine: {
      claude: 'Claude',
      opencode: 'DeepSeek',
    },
    state: {
      working: 'trabajando',
      blocked: 'te espera',
      done: 'terminado',
      failed: 'falló',
      stopped: 'parado',
    },
    review: {
      round: 'ronda {{round}} de {{maxRounds}}',
      empty: 'sin revisiones',
      phase: {
        checks: 'pasando tests',
        reviewing: 'revisando',
        fixing: 'corrigiendo',
        approved: 'aprobada',
        stopped: 'parada',
      },
    },
  },
};
