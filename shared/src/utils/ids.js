"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.uuid = uuid;
exports.randomHex = randomHex;
exports.sha256 = sha256;
const node_crypto_1 = __importDefault(require("node:crypto"));
function uuid() {
    return node_crypto_1.default.randomUUID();
}
function randomHex(bytes = 16) {
    return node_crypto_1.default.randomBytes(bytes).toString('hex');
}
function sha256(input) {
    return node_crypto_1.default.createHash('sha256').update(input, 'utf8').digest('hex');
}
//# sourceMappingURL=ids.js.map