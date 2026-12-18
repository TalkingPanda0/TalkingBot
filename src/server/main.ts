import compression from "compression";
import express, { Express, Request, Response } from "express";
import bodyParser from "body-parser";
import cookieParser from "cookie-parser";
import * as http from "http";
import { TalkingBot } from "./talkingbot.ts";
import { sign, verify } from "jsonwebtoken";
import fileUpload, { UploadedFile } from "express-fileupload";
import { createServer as createViteServer } from "vite";
import cors from "cors";
import { getDiscordUserId, isDiscordAuthData } from "../shared/util.ts";
import { handleKofiEvent, isKofiEvent } from "./kofi.ts";
import { readdir, rename } from "node:fs/promises";
import { CONFIG } from "./env.ts";
import { ChatMetaData, DiscordAuthData, File } from "../shared/types.ts";
import path, { join } from "node:path";
import { getTTSSounds } from "./alerts.ts";
import { mkdir } from "node:fs/promises";

const app: Express = express();
const server = http.createServer(app);
const bot: TalkingBot = new TalkingBot(server);
const root = join(__dirname, "../../config/");

mkdir(join(root,"/public"),{recursive: true});

app.use(compression());
app.use(express.static("public"));
app.use(express.static("config/sounds"));
app.use(express.static("config/images"));
app.use(express.static("config/public"));
app.use(bodyParser.text());
app.use(cors());
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use(
  fileUpload({
    useTempFiles: true,
    tempFileDir: "/tmp/",
  }),
);

// Public API
app.use("/get", async (req, res) => {
  if (req.method != "GET") {
    res.sendStatus(400);
    return;
  }

  switch (req.path) {
    case "/messages": {
      if (!req.query.date) {
        res.sendStatus(400);
        return;
      }
      const messages = await bot.chatLogger.getMessages(
        req.query.date.toString(),
      );
      res.send(messages);
      break;
    }
    case "/soundEffects": {
      res.send(await getTTSSounds());
      break;
    }

    case "/docs": {
      res.send(bot.commandHandler.getDocs());
      break;
    }

    case "/credits": {
      res.send(bot.credits.getCreditsList());
      break;
    }
    case "/chatInfo": {
      const info: ChatMetaData = {
        cheerEmotes: bot.twitch.cheerEmotes.getPossibleNames(),
        channelId: bot.twitch.channel.id,
      };
      res.send(JSON.stringify(info));
      break;
    }
  }
});

app.get("/login", async (_, res) => {
  res.redirect(CONFIG.discord.loginUrl);
});

export async function checkForMod(
  req: Request,
  res: Response,
): Promise<string | null> {
  try {
    const decoded = verify(req.cookies.discord_auth, CONFIG.secrets.jwt);
    if (!isDiscordAuthData(decoded)) {
      res.redirect("/login");
      return null;
    }

    const discordAuth: DiscordAuthData = decoded;
    const discordId = await getDiscordUserId(discordAuth);
    if (!discordId || !(await bot.discord.isStreamMod(discordId))) {
      res.redirect("/login");
      return null;
    }
    return discordId;
  } catch {
    // No discord_auth cookie was found
    res.redirect("/login");
    return null;
  }
}

// Mod-only API
app.use("/control/api", async (req, res) => {
  let discordId = await checkForMod(req, res);
  if (!discordId) return;
  console.log(
    `Control - id: ${discordId}, method: ${req.method}, path: ${req.path}, query params: ${JSON.stringify(req.query)}, body: ${JSON.stringify(req.body)} ip: ${req.ip} / ${req.get("X-Real-IP")}`,
  );

  switch (req.method) {
    case "GET":
      switch (req.path) {
        case "/command/get": {
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          const command = bot.commandHandler.getCustomCommand(
            req.query.name.toString(),
          );
          if (command == null) res.send(404);
          res.send(command);
          break;
        }
        case "/command/list":
          res.send(bot.commandHandler.getCustomCommandList());
          break;

        case "/command/alias/list":
          res.send(bot.commandHandler.getCommandAliasList());
          break;
        case "/modulemanager/list":
          res.send(bot.moduleManager.getModuleList());
          break;
        case "/modulemanager/get":
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          res.send(
            await bot.moduleManager.getModuleFile(req.query.name.toString()),
          );
          break;
        case "/modtext/get":
          res.send(bot.modtext);
          break;
        case "/modtext/getcanvas":
          res.send(bot.modtextCanvas);
          break;
        case "/modtext/getdata":
          res.send(bot.getModTextData());
          break;
        case "/modtext/getimages":
          res.send(await readdir(__dirname + "/../../config/images"));
          break;
        default:
          res.sendStatus(404);
          break;

        case "/fm/folder": {
          const folder = req.query.folder?.toString();

          if (folder == undefined) {
            const folders: File[] = [
              { name: "public", type: "folder" },
              { name: "modules", type: "folder" },
              { name: "images", type: "folder" },
              { name: "sounds", type: "folder" },
            ];
            res.send(folders);
            break;
          }

          const files = await readdir(join(root, folder), {
            withFileTypes: true,
          });
          const promises = files.map(async (file) => {
            if (file.isDirectory()) {
              return { name: file.name, type: "folder" };
            }
            const bunFile = Bun.file(join(file.parentPath, file.name));
            const type = bunFile.type;
            return { name: file.name, type };
          });
          res.send(await Promise.all(promises));

          break;
        }

        case "/fm/file": {
          const filename = req.query.file?.toString();
          if (filename == null) {
            res.sendStatus(400);
            break;
          }
          const file = Bun.file(join(root, filename));
          if (!(await file.exists())) {
            res.sendStatus(404);
            break;
          }
          res.send(await file.bytes());
          break;
        }
      }
      break;
    case "POST":
      switch (req.path) {
        case "/command/add": {
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          const command = req.query.name.toString();
          if (!req.body || !command) {
            res.sendStatus(400);
            return;
          }
          const result = bot.commandHandler.addCustomCommand(command, req.body);
          if (result == "") {
            res.sendStatus(200);
            return;
          }
          res.status(400);
          res.send(result);
          break;
        }

        case "/command/set": {
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          const name = req.query.name.toString();
          if (!req.body || !name) {
            res.sendStatus(400);
            return;
          }
          bot.commandHandler.setCustomCommand(name, req.body);
          res.sendStatus(200);
          break;
        }
        case "/command/delete":
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          bot.commandHandler.deleteCustomCommand(req.query.name.toString());
          res.sendStatus(200);
          break;

        case "/command/alias/add": {
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          const alias = req.query.name.toString();
          if (!req.body || !alias) {
            res.sendStatus(400);
            return;
          }
          const aliasAddResult = bot.commandHandler.addCommandAlias(
            alias,
            req.body,
          );
          if (aliasAddResult == "") {
            res.sendStatus(200);
            return;
          }
          res.status(400);
          res.send(aliasAddResult);
          break;
        }
        case "/command/alias/set": {
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          const alias = req.query.name.toString();
          if (!req.body || !alias) {
            res.sendStatus(400);
            return;
          }
          bot.commandHandler.setCommandAlias(alias, req.body);
          res.sendStatus(200);
          break;
        }
        case "/command/alias/delete":
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          bot.commandHandler.deleteCommandAlias(req.query.name.toString());
          res.sendStatus(200);
          break;

        case "/modulemanager/enable":
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          await bot.moduleManager.enableModule(req.query.name as string);
          res.sendStatus(200);
          break;
        case "/modulemanager/disable":
          if (!req.query.name) {
            res.send(400);
            break;
          }
          await bot.moduleManager.disableModule(req.query.name as string);
          res.sendStatus(200);
          break;

        case "/modulemanager/delete":
          if (!req.query.name) {
            res.send(400);
            break;
          }
          await bot.moduleManager.deleteModule(req.query.name as string);
          res.sendStatus(200);
          break;

        case "/modulemanager/reload":
          await bot.moduleManager.loadModules();
          res.sendStatus(200);
          break;

        case "/modulemanager/reloadmodule":
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          bot.moduleManager.reloadModule(req.query.name.toString());
          break;

        case "/modulemanager/set":
          if (!req.query.name || !req.body) {
            res.sendStatus(400);
            break;
          }
          await bot.moduleManager.setModuleFile(
            req.query.name.toString(),
            req.body,
          );
          res.sendStatus(200);
          break;

        case "/modtext/set":
          bot.modtext = req.body;
          await bot.updateModText();
          res.sendStatus(200);
          break;

        case "/modtext/setcanvas":
          bot.modtextCanvas = JSON.parse(req.body);
          await bot.updateModTextCanvas();
          res.sendStatus(200);
          break;

        case "/modtext/updatecanvas":
          bot.iomodtext.send("canvasUpdated", JSON.parse(req.body));
          res.sendStatus(200);
          break;

        case "/overlay":
          await bot.handleControl(JSON.parse(req.body));
          res.sendStatus(200);
          break;

        case "/soundEffects/delete": {
          if (req.query.name == null) {
            res.send(400);
            break;
          }
          const file = Bun.file(
            `${__dirname}/../../config/sounds/${req.query.name.toString()}.mp3`,
          );
          console.log(`deleting ${file.name}`);
          file
            .delete()
            .then(() => {
              res.sendStatus(200);
            })
            .catch((e) => {
              console.error(e);
              res.status(400).send(e);
            });
          break;
        }
        case "/soundEffects/rename": {
          if (req.query.name == null || req.query.newName == null) {
            res.send(400);
            break;
          }
          const path = `${__dirname}/../../config/sounds`;
          const oldFile = `${path}/${req.query.name.toString()}.mp3`;
          const newFile = `${path}/${req.query.newName.toString()}.mp3`;
          console.log(`moving ${oldFile} to ${newFile}`);
          rename(oldFile, newFile)
            .then(() => {
              res.sendStatus(200);
            })
            .catch((e) => {
              console.error(e);
              res.status(400).send(e);
            });
          break;
        }
        case "/soundEffects/add": {
          if (!req.files || !req.files.sound || !req.body.name) {
            return res.status(422).send("No files were uploaded");
          }
          const uploadedFile = req.files.sound as UploadedFile;
          if (uploadedFile.mimetype != "audio/mpeg") {
            return res.status(422).send("This is not an mp3.");
          }
          const filePath = `${__dirname}/../../config/sounds/${req.body.name}.mp3`;
          uploadedFile.mv(filePath, (e) => {
            if (e) return res.status(500).send(e);
            res.sendStatus(200);
          });
          break;
        }
        case "/modtext/addimage": {
          if (!req.files || !req.files.image) {
            return res.status(422).send("No files were uploaded");
          }
          const uploadedImage = req.files.image as UploadedFile;
          if (!uploadedImage.mimetype.startsWith("image/")) {
            return res.status(422).send("This is not an image.");
          }
          let ext = "png";
          const match = uploadedImage.name.match(/\.[0-9a-z]+$/i);
          if (match) {
            ext = match[0];
          }
          const imagePath = `/${uploadedImage.md5}.${ext}`;
          uploadedImage.mv(
            `${__dirname}/../../config/images${imagePath}`,
            (e) => {
              if (e) return res.status(500).send(e);
              res.send(imagePath);
            },
          );
          break;
        }
        case "/modtext/removeImage": {
          if (!req.query.image) {
            res.sendStatus(400);
            break;
          }
          const file = Bun.file(
            __dirname + "/../../config/images/" + req.query.image,
          );
          if (!(await file.exists())) {
            res.sendStatus(404);
            break;
          }
          await file.delete();
          res.sendStatus(200);
          break;
        }
        default:
          res.sendStatus(404);
          break;

        case "/fm/file": {
          if (!req.files || !req.files.file || !req.body.name) {
            return res.status(422).send("No files were uploaded");
          }
          const uploadedFile = req.files.file as UploadedFile;
          const filePath = join(root, req.body.name);
          uploadedFile.mv(filePath, (e) => {
            if (e) return res.status(500).send(e);
            res.sendStatus(200);
          });
          break;
        }
        case "/fm/delete": {
          const filename = req.query.file?.toString();
          if (filename == null) {
            res.sendStatus(400);
            break;
          }
          const file = Bun.file(join(root, filename));
          if (!(await file.exists())) {
            res.sendStatus(404);
            break;
          }

          await file.delete();
          res.sendStatus(200);
          break;
        }
        case "/fm/rename": {
          const oldpath = req.query.old?.toString();
          const newpath = req.query.new?.toString();

          if (!oldpath || !newpath) {
            res.sendStatus(400);
            break;
          }
          await rename(join(root, oldpath), join(root, newpath));
          res.send(200);
        }
        case "/fm/newfile": {
          const filename = req.query.file?.toString();
          if (!filename) {
            res.sendStatus(400);
            break;
          }
          const file = Bun.file(join(root,filename));
          if ((await file.exists())) {
            res.status(400).send("File Already Exists.");
            break;
          }
          await file.write("");
          res.sendStatus(200);
          break;
        }
        case "/fm/newfolder": {
          const folderPath = req.query.folder?.toString();
          if (!folderPath) {
            res.sendStatus(400);
            break;
          }
          await mkdir(join(root,folderPath), { recursive: true });
          res.sendStatus(200);
          break;
        }
      }
  }
});

app.post("/kofi/webhook", (req, res) => {
  if (!CONFIG.secrets.kofi) {
    res.sendStatus(500);
  }

  const data = JSON.parse(req.body.data);
  if (!isKofiEvent(data)) {
    res.sendStatus(400);
    return;
  }

  if (data.verification_token !== CONFIG.secrets.kofi) {
    res.sendStatus(403);
    return;
  }
  handleKofiEvent(bot, data);
  res.sendStatus(200);
});

app.get("/auth", async (req, res) => {
  if (req.query.code == null) {
    res.send(400);
    return;
  }
  const accessData = await bot.getDiscordAccessToken(req.query.code.toString());
  if (accessData == null) {
    res.sendStatus(403);
    return;
  }
  const token = sign(accessData, CONFIG.secrets.jwt);
  res.set({
    "Set-Cookie": `discord_auth=${token};path=/control;max-age=${accessData.expires_in};HttpOnly;`,
    Location: "/control",
  });
  res.sendStatus(302);
});


async function listen() {
  if (process.env.NODE_ENV === "production") {
    app.use(express.static("dist"));
    app.get("/:page", (req, res, next) => {
      const file = path.resolve(
        __dirname,
        `../../dist/${req.params.page}.html`,
      );

      res.sendFile(file, (err) => {
        if (err) {
          next();
        }
      });
    });
    app.get("/control/:page", async (req, res, next) => {
      let discordId = await checkForMod(req, res);
      if (!discordId) return;

      const file = path.resolve(
        __dirname,
        `../../dist/control/${req.params.page}.html`,
      );

      res.sendFile(file, (err) => {
        if (err) {
          next();
        }
      });
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
      },
      appType: "mpa",
    });

    app.use(vite.middlewares);
  }

  server.listen(3000, () => {
    console.log("listening on *:3000");
  });
}




bot.initBot();
await listen();
app.use((req, res, next) => bot.moduleManager.handleRoute(req, res, next));

export async function exit() {
  console.log("Exitting...");
  await bot.cleanUp();
  server.close();
  process.exit();
}

process.on("SIGINT", async () => {
  await exit();
});
