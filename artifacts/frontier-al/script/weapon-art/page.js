import { shoot } from "./studio.js";
import { IDS, model } from "./models.js";
window.IDS = IDS;
window.shootWeapon = async (id) => { const { build, view } = model(id); return shoot(build, view); };
window.ready = true;
