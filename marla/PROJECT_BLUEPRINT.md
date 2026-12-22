# Juanita AI Assistant — Blueprint

## Visión

Un asistente personal que **trabaja aunque no lo mires**: revisa tus cuentas, detecta lo urgente, prepara borradores y te avisa, pero **nunca actúa en tu nombre fuera de Juanita sin tu aprobación explícita**. Autoalojado, con el proveedor de IA que elijas (incluido un modelo local) y honesto sobre lo que puede y no puede hacer cada plataforma.

## Usuarios objetivo

- Estudiantes: Canvas LMS, fechas de entrega, planes de estudio.
- Personas que gestionan comunidades: Páginas y Grupos de Facebook, preguntas sin responder.
- Profesionales técnicos: GitHub, correo, calendario y herramientas MCP.

## Principios (no negociables)

1. **Aprobación antes de actuar.** Leer, resumir, clasificar, redactar, informar y crear recordatorios internos es autónomo. Publicar, enviar, comentar o modificar fuera de Juanita requiere una aprobación específica, de un solo uso y con caducidad.
2. **Honestidad técnica.** No se finge una integración que la plataforma no permite (Grupos de Facebook), no se simulan acciones exitosas y no se declara "conectado" lo que no lo está. Cada respuesta del agente separa lo verificado, lo que diste tú, las suposiciones y las sugerencias.
3. **Solo APIs oficiales.** Nada de scraping no autorizado, endpoints ocultos, robo de sesión ni evasión de CAPTCHA.
4. **Tus datos, tus claves.** Credenciales cifradas en el servidor, nada de secretos en el frontend, en el APK ni en git. Sin consentimiento no se envía contenido privado a un proveedor de IA externo.
5. **El servidor es el que trabaja.** Las programaciones se ejecutan en el backend; el teléfono solo recibe avisos.
6. **Coste bajo y con tope.** Nunca se gasta más de lo que la persona fijó, ni se sube el límite sin su confirmación. Haiku para lo sencillo, Ollama como opción gratuita, comprobaciones de conectores sin IA cuando no hace falta y límites de iteraciones del agente.

## Alcance de la v0.1

Incluido: web + PWA, app Android, autenticación, chat con herramientas, 3 tipos de proveedor, tareas y proyectos, memoria gestionada por el usuario, documentos, borradores, programaciones con briefing diario e informe semanal, aprobaciones, auditoría, STOP, notificaciones (in-app, push y correo), conectores Canvas, GitHub, Google, Páginas de Meta, MCP y REST, asistente honesto de Facebook para Grupos, exportación y borrado de datos, Docker, CI y release.

Fuera de alcance por ahora: varios usuarios por organización (roles), 2FA, OAuth dinámico de MCP, envío de correo, Drive/Slack/Notion nativos (se conectan por MCP), app iOS.

## Criterios de "hecho" de la v0.1 y estado

| Criterio | Estado |
|---|---|
| Aplicación web funcional | ✅ Verificado por E2E (17 pasos) |
| Autenticación segura | ✅ Tests de API y de componentes |
| Chat de IA con al menos un proveedor | ✅ Probado con servidores simulados de OpenAI y Anthropic, y con Qwen real en Ollama. No probado con una clave real de Anthropic |
| Tareas persistentes, scheduler y briefing diario | ✅ Tests de integración con PostgreSQL real |
| Flujo de aprobación | ✅ Tests de un solo uso, caducidad y rechazo |
| Canvas (real si está autorizado, simulado si no) | ✅ Simulado. Real pendiente de credenciales |
| Asistente honesto de Facebook | ✅ |
| Framework MCP | ✅ Contra un servidor MCP simulado |
| Historial de actividad | ✅ |
| Despliegue reproducible | ✅ `docker compose up` verificado (migraciones, health, SPA, worker) |
| Build del APK | ✅ APK debug compilado y revisado localmente. No probado en un dispositivo |
| Release descargable en GitHub | ⏳ Workflow listo. Falta crear la etiqueta (requiere tu confirmación) |
| Documentación | ✅ |
