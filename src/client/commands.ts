import { CommandArgument, SubCommandDoc } from "../shared/types";
import { Marked } from "marked";

let showModOnly = false;

const commandTemplate = document.getElementById(
  "commandTemplate",
) as HTMLTemplateElement;
const argTemplate = document.getElementById(
  "argTemplate",
) as HTMLTemplateElement;
const commandList = document.getElementById("commandList") as HTMLDivElement;
const modOnlyToggle = document.getElementById(
  "modOnlyToggle",
) as HTMLDivElement;

const marked = new Marked();

async function parseMd(text: string): Promise<string> {
  return await marked.parseInline(text);
}

async function createArg(arg: CommandArgument): Promise<DocumentFragment> {
  const clone = document.importNode(argTemplate.content, true);
  const argElement = clone.querySelector<HTMLSpanElement>(".arg")!;
  const argMd = clone.querySelector<HTMLSpanElement>(".argMd")!;
  const argName = clone.querySelector<HTMLSpanElement>(".argName")!;

  if (arg.optional) argElement.classList.add("optional");
  argElement.tabIndex = 0;

  argName.textContent = arg.name;
  argMd.innerHTML = await parseMd(arg.md);

  return clone;
}

async function createCommand(
  commandName: string,
  doc: SubCommandDoc,
  modOnly?: boolean,
): Promise<DocumentFragment> {
  const clone = document.importNode(commandTemplate.content, true);
  const container = clone.querySelector<HTMLDivElement>(".commandContainer")!;
  const name = clone.querySelector<HTMLDivElement>(".name")!;
  const args = clone.querySelector<HTMLDivElement>(".args")!;
  const md = clone.querySelector<HTMLDivElement>(".md")!;

  name.innerText = `${commandName} ${doc.subCommand ?? ""}`;

  if (doc.modOnly != undefined) modOnly = doc.modOnly;

  if (doc.args && doc.args.length != 0) {
    for (const arg of doc.args) {
      args.appendChild(await createArg(arg));
    }
  }

  md.innerHTML = await parseMd(doc.md);

  if (modOnly) {
    container.classList.add("modOnly");
    if(!showModOnly) container.style.display = "none";
  } 

  return clone;
}

async function getCommands() {
  const commands: {
    command: string;
    docs: SubCommandDoc[];
    modOnly?: boolean;
  }[] = await (await fetch("/get/docs")).json();

  for (const command of commands) {
    for (const subcmd of command.docs) {
      commandList.appendChild(
        await createCommand(command.command, subcmd, command.modOnly),
      );
    }
  }
}

getCommands();

function updateModOnly() {
  document.querySelectorAll(".modOnly").forEach((e) => {
    const el = e as HTMLDivElement;
    el.style.display = showModOnly ? "" : "none";
  });
  modOnlyToggle.style.opacity = showModOnly ? "100%" : "50%";
}
modOnlyToggle.onclick = () => {
  showModOnly = !showModOnly;
  updateModOnly();
};
