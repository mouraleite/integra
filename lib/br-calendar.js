// Calendário de dias úteis (feriados nacionais): o arquivo fica em js/nucleo para valer também no navegador
// (/lib/* não é servido). Os módulos do servidor continuam usando require("./br-calendar").
module.exports = require("../js/nucleo/br-calendar.js");
