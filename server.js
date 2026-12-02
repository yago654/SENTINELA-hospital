
const express = require("express");
const fs = require("fs");
const path = require("path");
const cors = require("cors");

const app = express();

// ==================== CONFIGURAÇÃO DO RENDER ====================

const PORT = process.env.PORT || 3000;
const HOST = "0.0.0.0";

// ==================== CAMINHOS ====================

const FRONTEND_DIR = path.join(__dirname, "frontend");

// No Render, configure DATA_DIR=/var/data
// Localmente, utiliza a pasta do projeto.
const DATA_DIR = process.env.DATA_DIR || __dirname;

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_FILE = path.join(DATA_DIR, "db.json");

// ==================== CONFIGURAÇÃO ====================

app.disable("x-powered-by");

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

app.use(cors({
  origin: process.env.FRONTEND_ORIGIN || "http://localhost:3000"
}));

app.use(express.static(FRONTEND_DIR));

// ==================== BANCO DE DADOS JSON ====================

function emptyDB() {
  return {
    usuarios: [],
    pacientes: [],
    triagens: [],
    consultas: [],
    tv_chamada: null,
    tv_historico: []
  };
}

function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    const db = emptyDB();
    writeDB(db);
    return db;
  }

  const content = fs.readFileSync(DB_FILE, "utf8");
  const db = JSON.parse(content);

  db.usuarios ??= [];
  db.pacientes ??= [];
  db.triagens ??= [];
  db.consultas ??= [];
  db.tv_chamada ??= null;
  db.tv_historico ??= [];

  return db;
}

function writeDB(data) {
  const tempFile = `${DB_FILE}.tmp`;

  fs.writeFileSync(
    tempFile,
    JSON.stringify(data, null, 2),
    "utf8"
  );

  fs.renameSync(tempFile, DB_FILE);
}

// ==================== FUNÇÕES AUXILIARES ====================

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    const error = new Error(`O campo "${field}" é obrigatório.`);
    error.status = 400;
    throw error;
  }

  return value.trim();
}

function optionalText(value) {
  if (value == null) return "";

  if (typeof value !== "string") {
    const error = new Error("Campo de texto inválido.");
    error.status = 400;
    throw error;
  }

  return value.trim();
}

function nextId(items) {
  return items.reduce(
    (max, item) => Math.max(max, Number(item.id) || 0),
    0
  ) + 1;
}

function handleError(res, error) {
  console.error("Erro:", error);

  return res.status(error.status || 500).json({
    erro: error.status
      ? error.message
      : "Ocorreu um erro interno no servidor."
  });
}

// ==================== PÁGINA INICIAL ====================

app.get("/", (req, res) => {
  const indexPath = path.join(FRONTEND_DIR, "index.html");

  if (!fs.existsSync(indexPath)) {
    return res.status(404).send(
      "index.html não encontrado na pasta frontend."
    );
  }

  return res.sendFile(indexPath);
});

// ==================== STATUS DO SERVIDOR ====================

app.get("/api/status", (req, res) => {
  res.set("Cache-Control", "no-store");

  return res.json({
    sucesso: true,
    mensagem: "Servidor hospitalar funcionando.",
    horario: new Date().toISOString()
  });
});

// ==================== USUÁRIOS ====================

app.get("/usuarios", (req, res) => {
  try {
    const db = readDB();

    const usuariosPublicos = db.usuarios.map(
      ({ senha, ...usuario }) => usuario
    );

    return res.json(usuariosPublicos);
  } catch (error) {
    return handleError(res, error);
  }
});

// Cadastrar usuário
app.post("/usuarios", (req, res) => {
  try {
    const usuario = requiredText(req.body?.usuario, "usuario");
    const senha = requiredText(req.body?.senha, "senha");
    const tipo = requiredText(req.body?.tipo, "tipo");

    const tiposPermitidos = [
      "atendimento",
      "triagem",
      "medico"
    ];

    if (!tiposPermitidos.includes(tipo)) {
      return res.status(400).json({
        erro: "Selecione um setor válido."
      });
    }

    if (senha.length < 4) {
      return res.status(400).json({
        erro: "A senha deve ter pelo menos 4 caracteres."
      });
    }

    const db = readDB();

    const existe = db.usuarios.some(
      u => u.usuario.toLowerCase() === usuario.toLowerCase()
    );

    if (existe) {
      return res.status(409).json({
        erro: "Este nome de usuário já está cadastrado."
      });
    }

    const novoUsuario = {
      id: nextId(db.usuarios),
      usuario,
      senha,
      tipo,
      createdAt: new Date().toISOString()
    };

    db.usuarios.push(novoUsuario);
    writeDB(db);

    const { senha: senhaRemovida, ...usuarioPublico } = novoUsuario;

    return res.status(201).json({
      sucesso: true,
      mensagem: "Usuário cadastrado com sucesso!",
      usuario: usuarioPublico
    });

  } catch (error) {
    return handleError(res, error);
  }
});

// ==================== LOGIN ====================

app.post("/login", (req, res) => {
  try {
    const usuario = requiredText(
      req.body?.usuario,
      "usuario"
    ).toLowerCase();

    const senha = requiredText(
      req.body?.senha,
      "senha"
    );

    const db = readDB();

    const user = db.usuarios.find(u =>
      typeof u.usuario === "string" &&
      typeof u.senha === "string" &&
      u.usuario.trim().toLowerCase() === usuario &&
      u.senha === senha
    );

    if (!user) {
      return res.status(401).json({
        erro: "Usuário ou senha inválidos."
      });
    }

    const { senha: senhaRemovida, ...userPublic } = user;

    res.set("Cache-Control", "no-store");

    return res.json(userPublic);

  } catch (error) {
    return handleError(res, error);
  }
});

// ==================== TRIAGEM ====================

app.post("/triagem", (req, res) => {
  try {
    const nome = requiredText(req.body?.nome, "nome");
    const sintoma = requiredText(req.body?.sintoma, "sintoma");

    const db = readDB();

    let temperatura = null;

    if (
      req.body.temperatura !== undefined &&
      req.body.temperatura !== null &&
      req.body.temperatura !== ""
    ) {
      temperatura = Number(req.body.temperatura);

      if (
        !Number.isFinite(temperatura) ||
        temperatura < 25 ||
        temperatura > 45
      ) {
        return res.status(400).json({
          erro: "Temperatura inválida."
        });
      }
    }

    const riscosPermitidos = [
      "vermelho",
      "laranja",
      "amarelo",
      "verde",
      "azul"
    ];

    const riscoInformado = optionalText(
      req.body?.risco
    ).toLowerCase();

    if (
      riscoInformado &&
      !riscosPermitidos.includes(riscoInformado)
    ) {
      return res.status(400).json({
        erro: "Classificação de risco inválida."
      });
    }

    const triagem = {
      id: nextId(db.triagens),
      nome,
      sintoma,
      temperatura,
      alergia: optionalText(req.body?.alergia),
      observacao: optionalText(req.body?.observacao),
      risco: riscoInformado || "pendente",
      status: "aguardando_medico",
      createdAt: new Date().toISOString()
    };

    db.triagens.push(triagem);
    writeDB(db);

    return res.status(201).json(triagem);

  } catch (error) {
    return handleError(res, error);
  }
});

app.get("/triagens", (req, res) => {
  try {
    return res.json(readDB().triagens);
  } catch (error) {
    return handleError(res, error);
  }
});

// ==================== TV DE CHAMADAS ====================

app.post("/tv/chamar", (req, res) => {
  try {
    const localTipo = requiredText(
      req.body?.localTipo,
      "localTipo"
    );

    const localNumero = requiredText(
      String(req.body?.localNumero ?? ""),
      "localNumero"
    );

    const paciente = requiredText(
      req.body?.paciente,
      "paciente"
    );

    const db = readDB();

    const chamada = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      localTipo,
      localNumero,
      paciente,
      hora: new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit"
      })
    };

    db.tv_chamada = chamada;

    if (!Array.isArray(db.tv_historico)) {
      db.tv_historico = [];
    }

    db.tv_historico.unshift(chamada);
    db.tv_historico = db.tv_historico.slice(0, 5);

    writeDB(db);

    return res.status(201).json({
      sucesso: true,
      chamada,
      historico: db.tv_historico
    });

  } catch (error) {
    return handleError(res, error);
  }
});

app.get("/tv/chamada", (req, res) => {
  try {
    const db = readDB();

    res.set("Cache-Control", "no-store");

    return res.json({
      chamada: db.tv_chamada || null,
      historico: Array.isArray(db.tv_historico)
        ? db.tv_historico
        : []
    });

  } catch (error) {
    return handleError(res, error);
  }
});

// ==================== LISTA DE MEDICAÇÕES ====================

app.get("/lista-medicacoes", (req, res) => {
  res.set("Cache-Control", "no-store");

  return res.json([
    "Dipirona",
    "Paracetamol",
    "Ibuprofeno",
    "Amoxicilina",
    "Azitromicina",
    "Loratadina",
    "Omeprazol",
    "Buscopan",
    "Dramin",
    "Soro fisiológico"
  ]);
});

// ==================== CONSULTAS ====================

app.post("/consulta", (req, res) => {
  try {
    const paciente = requiredText(
      req.body?.paciente,
      "paciente"
    );

    const diagnostico = requiredText(
      req.body?.diagnostico,
      "diagnostico"
    );

    const db = readDB();

    const consulta = {
      id: nextId(db.consultas),
      paciente,
      diagnostico,
      medicacao: optionalText(req.body?.medicacao),
      obs: optionalText(req.body?.obs),
      createdAt: new Date().toISOString()
    };

    db.consultas.push(consulta);
    writeDB(db);

    return res.status(201).json(consulta);

  } catch (error) {
    return handleError(res, error);
  }
});

app.get("/medicacoes", (req, res) => {
  try {
    return res.json(readDB().consultas);
  } catch (error) {
    return handleError(res, error);
  }
});

// ==================== ERROS ====================

app.use((req, res) => {
  return res.status(404).json({
    erro: "Rota não encontrada."
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error instanceof SyntaxError && error.status === 400) {
    return res.status(400).json({
      erro: "O corpo da requisição contém JSON inválido."
    });
  }

  return handleError(res, error);
});

// ==================== INICIALIZAÇÃO ====================

const server = app.listen(PORT, HOST, () => {
  console.log("===================================");
  console.log("       SISTEMA HOSPITALAR");
  console.log("===================================");
  console.log(`Servidor iniciado na porta ${PORT}`);
  console.log(`Host: ${HOST}`);
  console.log(`Frontend: ${FRONTEND_DIR}`);
  console.log(`Banco de dados: ${DB_FILE}`);

  console.log(
    "index.html encontrado:",
    fs.existsSync(path.join(FRONTEND_DIR, "index.html"))
  );

  console.log("Servidor iniciado com sucesso!");
});

server.on("error", error => {
  if (error.code === "EADDRINUSE") {
    console.error(`A porta ${PORT} já está em uso.`);
  } else {
    console.error("Erro ao iniciar:", error.message);
  }

  process.exitCode = 1;
});
