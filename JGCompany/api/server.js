const http = require("http");

const PORT = process.env.PORT || 3000;
const ASAAS_BASE_URL = "https://api.asaas.com/v3";
const PRODUCT_VALUE = 19.90;
const PRODUCT_NAME = "JG Company - Kit de Atendimento e Orcamentos pelo WhatsApp";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "https://jg-company-avmq.onrender.com";

function send(res, status, data, origin) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": origin || ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, asaas-access-token",
    "Vary": "Origin"
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 20000) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && origin !== ALLOWED_ORIGIN) return send(res, 403, { error: "Origin not allowed" }, origin);

  if (req.method === "OPTIONS") return send(res, 204, {}, origin);
  if (req.method === "GET" && req.url === "/health") {
    return send(res, 200, {
      service: "JG Company Asaas API",
      status: "online",
      gateway: "Asaas",
      environment: "production",
      credentialsConfigured: Boolean(process.env.ASAAS_API_KEY)
    }, origin);
  }

  if (req.method === "POST" && req.url === "/create-checkout") {
    if (!process.env.ASAAS_API_KEY) {
      return send(res, 503, { error: "Gateway ainda nao configurado. Cadastre ASAAS_API_KEY no Render." }, origin);
    }
    try {
      const body = await readBody(req);
      const email = typeof body.email === "string" ? body.email.trim().slice(0, 160) : undefined;
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : undefined;

      const payload = {
        name: PRODUCT_NAME,
        description: "Produto digital JG Company. Entrega apos confirmacao do pagamento.",
        value: PRODUCT_VALUE,
        billingType: "UNDEFINED",
        chargeType: "DETACHED",
        externalReference: "JG-PROD-001",
        notificationEnabled: true,
        isAddressRequired: false
      };

      const response = await fetch(ASAAS_BASE_URL + "/paymentLinks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "JGCompany/1.0.0",
          "access_token": process.env.ASAAS_API_KEY
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        console.error("Asaas checkout error", response.status, JSON.stringify(result));
        return send(res, 502, { error: "Nao foi possivel criar o checkout no Asaas.", details: result.errors || [] }, origin);
      }
      return send(res, 201, {
        checkoutUrl: result.url,
        paymentLinkId: result.id,
        value: PRODUCT_VALUE,
        currency: "BRL",
        customerNameReceived: Boolean(name),
        customerEmailReceived: Boolean(email)
      }, origin);
    } catch (error) {
      console.error("Checkout error", error.message);
      return send(res, 400, { error: "Dados invalidos para iniciar o checkout." }, origin);
    }
  }

  if (req.method === "POST" && req.url === "/webhooks/asaas") {
    const expected = process.env.ASAAS_WEBHOOK_TOKEN;
    const received = req.headers["asaas-access-token"];
    if (!expected || !received || received !== expected) {
      return send(res, 401, { error: "Webhook authentication failed" }, origin);
    }
    try {
      const event = await readBody(req);
      const allowedEvents = ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"];
      if (allowedEvents.includes(event.event)) {
        const payment = event.payment || {};
        if (payment.externalReference === "JG-PROD-001") {
          console.log("JG_PRODUCT_PAYMENT_CONFIRMED", JSON.stringify({
            event: event.event,
            paymentId: payment.id,
            status: payment.status,
            value: payment.value
          }));
          // Persistent order storage and automatic file delivery are not enabled yet.
        }
      }
      return send(res, 200, { received: true }, origin);
    } catch (error) {
      return send(res, 400, { error: "Invalid webhook payload" }, origin);
    }
  }

  return send(res, 404, { error: "Not found" }, origin);
});

server.listen(PORT, () => console.log("JG Company Asaas API listening on " + PORT));
