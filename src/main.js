import { createDdlReviewViewer } from './viewer.js';
import example from './sample.sql?raw';

const viewer = createDdlReviewViewer(document.querySelector('#app'));
viewer.setDDL({ sql: example, sourceName: 'sample.sql（架空の宿泊予約）' });
