# Juanita en un servidor encendido las 24 horas

Con Juanita en tu ordenador, las revisiones programadas se paran cuando lo apagas. En un servidor alquilado siguen, y el móvil entra sin Tailscale ni túneles.

**No hace falta para usar Claude.** El apartado 1 funciona igual con Juanita en tu ordenador. Prueba así primero y alquila el servidor solo si echas en falta que trabaje con el ordenador apagado.

> **Qué está comprobado.** El instalador se ejecuta entero en cada cambio del código, en una máquina Ubuntu 24.04 limpia de GitHub: HTTPS, cuenta con código, trabajos en segundo plano, copia cifrada enviada fuera, borrado de los datos, recuperación y actualización (`e2e/server.sh`). **No se ha probado todavía** en un servidor alquilado ni con una clave de Anthropic real.

## Cuánto cuesta (cada cosa por separado)

| Concepto | Al mes | ¿Obligatorio? |
|---|---|---|
| Servidor de 1 CPU y 2 GB (referencia: DigitalOcean) | unos 12 USD | Sí, para que funcione con el ordenador apagado |
| API de Claude | lo que gastes, 10 USD como máximo | No: puedes usar Ollama en tu ordenador |
| Dominio propio | según el que elijas, se paga por años | No: el instalador usa una dirección gratuita `….sslip.io` |
| Copias fuera del servidor | 0 USD en [Cloudflare R2](https://developers.cloudflare.com/r2/pricing) hasta 10 GB, de sobra para Juanita; unos 2,40 USD si usas las copias semanales de DigitalOcean | Muy recomendable |

Los precios son de diciembre de 2026 y cambian: mira los de [DigitalOcean](https://www.digitalocean.com/pricing/droplets) y los de [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) antes de pagar.

**Antes de pagar nada**, comprueba que las dos empresas aceptan tu país y tu tarjeta. La lista de Anthropic está en [países admitidos](https://www.anthropic.com/legal/supported-regions). Si una falla, no pagues la otra.

## 1. La clave de Claude, con tope de gasto

La suscripción de Claude y la API se pagan por separado. Algunos planes (Max, Ultra y Team) incluyen un [crédito mensual para la API](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans): si tienes uno, míralo antes de pagar.

En [platform.claude.com](https://platform.claude.com):

1. Crea la cuenta y añade saldo en **Billing**. Empieza con poco: [no se devuelve y caduca al año](https://support.claude.com/en/articles/8977456-api-credits). Deja **apagada** la recarga automática (*auto-reload*): así no se cobra nada más cuando se acabe.
2. Crea un espacio de trabajo (**Workspaces → Create workspace**) solo para Juanita. El que viene por defecto no admite tope propio.
3. En los límites de gasto de ese espacio (**Spend limits → Workspace limits**), pon 10 USD al mes. Tiene que ser más bajo que el de la organización.
4. Crea la clave en [API keys](https://platform.claude.com/keys/api-keys) → **Create key**. Si pregunta dónde se ejecuta tu código, elige **En otro lugar** (*Somewhere else*): las demás opciones no dan una clave y Juanita la necesita, también en tu propio ordenador. Después:
   - **Linked account:** tu nombre.
   - **Scope:** el espacio de trabajo. No elijas *Organization*: esas claves piden un dato que Juanita no envía y dan error.
   - **Expires:** *Never*. Con otra opción, Juanita dejaría de funcionar ese día, y no se puede cambiar después.

   La clave completa se muestra una sola vez. Cópiala y no la envíes a nadie.
5. En Juanita: **Ajustes → Proveedores de IA → Añadir proveedor**, pega la clave, marca la autorización de Privacidad y pulsa **Probar**.

Los nombres de los botones de Anthropic pueden cambiar.

Hay tres frenos, y cada uno funciona aunque falle el anterior:

| Freno | Quién lo aplica | Dónde |
|---|---|---|
| 9,50 USD al mes | Juanita, antes de cada petición | Estadísticas → Uso de IA |
| 10 USD al mes | Anthropic | Límite del espacio de trabajo |
| El saldo que pusiste | Anthropic | Recarga automática apagada |

Juanita avisa a los 7 y a los 9 USD. Al llegar a 9,50 deja de pedir a Claude, pasa a Ollama si está conectado y deja en espera los trabajos que necesitan IA. Todo lo demás sigue.

## 2. El servidor

1. Crea un servidor (*Droplet* en DigitalOcean) con **Ubuntu 24.04 LTS**, 1 CPU y 2 GB. Mejor con llave SSH que con contraseña.
2. Ábrelo: en DigitalOcean, botón **Console** de la página del servidor.
3. Descarga el instalador:

```bash
curl -fsSL https://raw.githubusercontent.com/Ancylostoma/FX-Studio-1.0/claude/youthful-sagan-8qrkgi/marla/scripts/server-setup.sh -o marla.sh
```

4. Ejecútalo. Pregunta si tienes dominio (pulsa Enter si no) y tarda entre 5 y 20 minutos la primera vez:

```bash
sudo bash marla.sh
```

5. Al terminar escribe tres cosas: la **dirección** de Juanita, el **código** para crear tu cuenta y **dos claves**. Guarda las dos claves fuera del servidor, en papel o en un gestor de contraseñas. Sin ellas, las copias no se pueden abrir.
6. Abre la dirección, crea la cuenta con el código y, en la app del móvil, escribe la misma dirección.

El servidor nuevo empieza vacío: no copia lo que tengas en el ordenador (ver [ROADMAP](../ROADMAP.md)).

Qué deja hecho: Docker, cortafuegos (solo entran la administración y la web), actualizaciones de seguridad automáticas, 2 GB de memoria de intercambio, HTTPS que se renueva solo, límites de memoria por servicio y la base de datos sin salida a internet.

### Actualizar

El mismo comando del paso 3 y el del paso 4. Hace una copia antes y conserva las claves y los datos.

## 3. Copias de seguridad

Cada día se guarda una copia cifrada en el servidor (se conservan 7 días) y cada semana se restaura en una base de datos aparte para comprobar que sirve. Juanita avisa si una copia falla, si lleva más de 26 horas sin hacerse o si la comprobación no sale.

**Eso no basta:** si pierdes el servidor, pierdes también esas copias. Hay que sacarlas fuera. Mientras no lo hagas, Juanita te lo recuerda una vez al mes.

**Fuera del servidor**, en cualquier servicio compatible con S3 (Cloudflare R2, Backblaze B2, DigitalOcean Spaces…). Crea allí un contenedor (*bucket*) privado y una clave que solo pueda usar ese contenedor. Después abre la configuración:

```bash
sudo nano /opt/marla/.env
```

Rellena estas líneas, guarda con Ctrl+O y Enter, y sal con Ctrl+X:

```
BACKUP_S3_ENDPOINT=https://la-direccion-que-te-de-el-servicio
BACKUP_S3_BUCKET=nombre-del-contenedor
BACKUP_S3_REGION=la-region-que-indique
BACKUP_S3_KEY_ID=…
BACKUP_S3_SECRET=…
```

Aplica el cambio y pide una copia ahora mismo:

```bash
cd /opt/marla && sudo docker compose up -d backup && sleep 5 && sudo docker compose exec backup marla-backup now
```

Tiene que decir «Enviada fuera del servidor». Quedan siempre las copias de los últimos 7 días y una por mes, 12 como máximo. Se cifran antes de salir: el servicio no puede leerlas.

### Recuperar una copia

```bash
cd /opt/marla && sudo docker compose exec backup marla-backup list
```

Para la aplicación, restaura la que elijas y vuelve a arrancar:

```bash
cd /opt/marla && sudo docker compose stop api worker
```

```bash
cd /opt/marla && sudo docker compose exec backup marla-backup restore marla-2026-12-22.dump.enc
```

```bash
cd /opt/marla && sudo docker compose up -d
```

La base de datos anterior no se borra: queda guardada con otro nombre. Si la aplicación está en marcha, no cambia nada y lo dice.

**Si has perdido el servidor entero:** instala Juanita en uno nuevo. Antes de crear la cuenta, abre `/opt/marla/.env` y pon las dos claves que guardaste (`MARLA_ENCRYPTION_KEY` y `BACKUP_PASSPHRASE`) y los datos `BACKUP_S3_…`. Aplica con `cd /opt/marla && sudo docker compose up -d` y restaura una copia por su nombre fuera del servidor: `marla-dia-1.dump.enc` (lunes) a `marla-dia-7.dump.enc` (domingo), o `marla-mes-01.dump.enc` a `marla-mes-12.dump.enc`.

## 4. Límites de un solo servidor

- Si el servidor o su centro de datos cae, Juanita cae hasta que vuelva. Con copias diarias puedes perder hasta un día de cambios.
- En 2 GB no cabe Ollama con un modelo útil. Para usar el de tu ordenador, instala Tailscale en los dos y pon en Juanita la dirección privada del ordenador. Nunca abras Ollama a internet: no pide contraseña.
- **Estadísticas → Uso de IA → Estado del servidor** muestra procesador, memoria, disco, conexiones y copias. Juanita avisa con el disco al 85 % o la memoria al 92 %.

Cuándo crecer: primero, a 4 GB (en DigitalOcean se cambia de tamaño sin reinstalar). Después, la base de datos en un servicio gestionado, cambiando `DATABASE_URL`. Más adelante, API y worker en máquinas distintas: ya son procesos separados y varios workers no repiten trabajos.
