import type { ConnectorMaturity } from '@marla/shared';
import type { ConnectorAccount } from '../generated/prisma/client.ts';
import type { ConnectorCheckResult } from './base.ts';
import { checkCanvas } from './canvas.ts';
import { checkGithub } from './github.ts';
import { checkGoogle } from './google.ts';
import { checkFacebookPages } from './facebook.ts';
import { mcpHealth } from './mcp.ts';
import { checkTelegram } from './telegram.ts';
import { oauthConfigured } from './oauth.ts';
import { config } from '../config.ts';

/**
 * Connector catalog. `maturity` describes the CODE, honestly:
 *  - tested_mock: implemented and covered by automated tests against mock services.
 *  - planned: not implemented natively (may be reachable through an MCP server the provider offers).
 * Runtime state (connected / operational / error) comes from each ConnectorAccount.
 */
export interface ConnectorType {
  type: string;
  name: string;
  description: string;
  maturity: ConnectorMaturity;
  authModes: Array<'token' | 'oauth' | 'demo' | 'header'>;
  /** What is needed from the user or the server operator to activate it. */
  requirements: string[];
  /** Platform restrictions the UI must show. */
  limitations: string[];
  oauthProvider?: 'google' | 'canvas' | 'meta' | 'mcp';
  oauthReady?: boolean;
  docsUrl?: string;
}

export function connectorCatalog(): ConnectorType[] {
  return [
    {
      type: 'canvas',
      name: 'Canvas LMS',
      description: 'Cursos, tareas, fechas de entrega, anuncios, módulos y calendario.',
      maturity: 'tested_mock',
      authModes: ['token', 'oauth', 'demo'],
      requirements: [
        'URL de tu Canvas (p. ej. https://tuinstitucion.instructure.com)',
        'Token personal (Cuenta → Configuración → Nuevo token de acceso) si tu institución lo permite, o',
        'Developer Key OAuth2 emitida por el administrador de Canvas de tu institución',
      ],
      limitations: ['Juanita nunca entrega tareas, exámenes ni evaluaciones por ti.', 'Algunas instituciones desactivan los tokens personales.'],
      oauthProvider: 'canvas',
      oauthReady: oauthConfigured('canvas'),
      docsUrl: 'https://developerdocs.instructure.com/services/canvas',
    },
    {
      type: 'github',
      name: 'GitHub',
      description: 'Notificaciones, issues asignados y revisiones pendientes. Comentarios solo con aprobación.',
      maturity: 'tested_mock',
      authModes: ['token'],
      requirements: ['Token de acceso personal fine-grained (lectura de notificaciones, issues y PRs)'],
      limitations: [],
      docsUrl: 'https://docs.github.com/rest',
    },
    {
      type: 'google',
      name: 'Gmail y Google Calendar',
      description: 'Correos importantes sin leer y próximos eventos (solo lectura).',
      maturity: 'tested_mock',
      authModes: ['oauth'],
      requirements: ['Cliente OAuth de Google Cloud configurado en el servidor (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)'],
      limitations: ['Los alcances gmail.readonly requieren verificación de Google para uso por terceros.', 'Enviar correos no está implementado.'],
      oauthProvider: 'google',
      oauthReady: oauthConfigured('google'),
    },
    {
      type: 'facebook_pages',
      name: 'Páginas de Facebook (Meta Graph API)',
      description: 'Publicaciones y comentarios de las Páginas que administras. Publicar requiere tu aprobación.',
      maturity: 'tested_mock',
      authModes: ['oauth'],
      requirements: ['App de Meta con revisión aprobada para pages_show_list, pages_read_engagement y pages_manage_posts (META_APP_ID / META_APP_SECRET)'],
      limitations: ['Solo Páginas. Los Grupos no tienen API oficial desde abril de 2024 (usa el modo asistido o importación).'],
      oauthProvider: 'meta',
      oauthReady: oauthConfigured('meta'),
      docsUrl: 'https://developers.facebook.com/documentation/pages-api',
    },
    {
      type: 'telegram',
      name: 'Telegram',
      description: 'Publica textos y fotos en tus canales y grupos de Telegram con un bot tuyo, por la vía oficial.',
      maturity: 'tested_mock',
      authModes: ['token'],
      requirements: ['La clave de un bot tuyo: en Telegram, abre @BotFather y manda /newbot', 'Poner ese bot de administrador en tu canal, con permiso para publicar mensajes'],
      limitations: ['El bot no entra en tu cuenta ni lee tus chats: solo escribe donde tú lo pongas.', 'Con fotos caben 1024 letras; sin fotos, 4096.', 'Telegram no deja que un bot vuelva a leer un canal: de cada publicación queda el número que da al aceptarla.'],
      docsUrl: 'https://core.telegram.org/bots/api',
    },
    {
      type: 'canva',
      name: 'Canva',
      description: 'Busca y lee tus diseños, y crea o exporta diseños con tu aprobación. Usa el servidor oficial de Canva para asistentes.',
      maturity: 'tested_mock',
      authModes: ['oauth'],
      requirements: [
        `Conéctalo desde el ordenador donde está instalada Juanita, abriendo ${config.PUBLIC_WEB_URL} (después funciona también en el móvil)`,
        'Una cuenta de Canva: inicias sesión en la web de Canva y Juanita nunca ve tu contraseña',
      ],
      limitations: [
        'Crear y exportar diseños pide tu aprobación cada vez.',
        'Lo que Canva permite depende de tu plan de Canva.',
        'No tiene revisión periódica de cambios.',
      ],
      oauthProvider: 'mcp',
      oauthReady: true,
      docsUrl: 'https://www.canva.dev/docs/mcp/',
    },
    {
      type: 'mcp',
      name: 'Servidor MCP remoto',
      description: 'Cualquier servidor Model Context Protocol por HTTP (Streamable HTTP o SSE). Tú decides el permiso de cada herramienta.',
      maturity: 'tested_mock',
      authModes: ['header', 'oauth'],
      requirements: [
        'URL https del servidor MCP',
        'Cabecera de autenticación, o inicio de sesión OAuth si el servidor lo ofrece',
        `Si usas OAuth, conéctalo desde el ordenador donde está instalada Juanita (${config.PUBLIC_WEB_URL})`,
      ],
      limitations: ['Algunos proveedores solo aceptan aplicaciones registradas en su portal: en ese caso necesitas un Client ID.'],
      oauthProvider: 'mcp',
      oauthReady: true,
    },
    {
      type: 'custom_rest',
      name: 'API REST personalizada',
      description: 'Una API propia con URL base y cabeceras. GET es lectura; otros métodos requieren aprobación.',
      maturity: 'tested_mock',
      authModes: ['header'],
      requirements: ['URL base https', 'Cabeceras de autenticación (opcional)'],
      limitations: [],
    },
    ...['slack', 'notion', 'dropbox', 'microsoft'].map<ConnectorType>((type) => ({
      type,
      name: { slack: 'Slack', notion: 'Notion', dropbox: 'Dropbox', microsoft: 'Microsoft 365' }[type]!,
      description: 'Sin adaptador nativo todavía. Si el proveedor ofrece un servidor MCP oficial, conéctalo como “Servidor MCP remoto”.',
      maturity: 'planned',
      authModes: [],
      requirements: ['Verificar si el proveedor publica un servidor MCP o API con OAuth'],
      limitations: ['No implementado de forma nativa'],
    })),
  ];
}

export function connectorType(type: string) {
  return connectorCatalog().find((c) => c.type === type);
}

/** Runs the read-only periodic check for a connector account. */
export async function runConnectorCheck(c: ConnectorAccount): Promise<ConnectorCheckResult> {
  switch (c.type) {
    case 'canvas':
      return checkCanvas(c);
    case 'github':
      return checkGithub(c);
    case 'google':
      return checkGoogle(c);
    case 'facebook_pages':
      return checkFacebookPages(c);
    case 'telegram':
      return checkTelegram(c);
    case 'mcp': {
      const h = await mcpHealth(c);
      return { ok: h.ok, summary: h.ok ? 'Servidor MCP accesible' : `Error: ${h.error}`, items: [], changes: [] };
    }
    default:
      return { ok: true, summary: 'Sin comprobación periódica para este tipo', items: [], changes: [] };
  }
}
