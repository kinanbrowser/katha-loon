// Extra settings sections, each kept in ./settings/<name>.js (ZATCA, print designer, roles, audit, backup, import, about, master data).
import { zatca } from './settings/zatca.js';
import { printing } from './settings/printing.js';
import { roles } from './settings/roles.js';
import { audit } from './settings/audit.js';
import { backup } from './settings/backup.js';
import { importer } from './settings/import.js';
import { about } from './settings/about.js';
import { categories, item_categories, units } from './settings/masterdata.js';
import { notifications } from './settings/notifications.js';
import { cloud } from './settings/cloud.js';

export const EXT = { zatca, printing, roles, audit, backup, import: importer, about, categories, item_categories, units, notifications, cloud };
