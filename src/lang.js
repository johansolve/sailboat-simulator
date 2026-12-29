// separate small bundle, so the page is translated before the large app.js has arrived
import { translatePage } from './i18n.js';

translatePage();
