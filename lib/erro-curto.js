/* 24/12/2026: resume mensagens de erro para o log. Quando o Supabase (ou outro serviço atrás da Cloudflare)
   cai, a mensagem vem como a página HTML inteira de erro (521/522/525) e enchia o log da Vercel.
   Aqui vira "Serviço fora do ar (522: Connection timed out)". Outras mensagens só são cortadas no tamanho. */
function erroCurto(e, max) {
  const msg = String((e && e.message) || e || "");
  if (/<!DOCTYPE html|<html/i.test(msg)) {
    const t = msg.match(/<title>[^<|]*\|\s*([^<]+)<\/title>/i) || msg.match(/<title>([^<]+)<\/title>/i);
    return "Serviço fora do ar (" + (t ? t[1].trim() : "página de erro") + ")";
  }
  return msg.slice(0, max || 300);
}
module.exports = { erroCurto };
