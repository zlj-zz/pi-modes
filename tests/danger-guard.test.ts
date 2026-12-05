// Agent-file protection checks for danger.ts — run: npm test
import { strict as assert } from "node:assert";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, agentFileThreat, isBashSafe, killDecision, loadConfig, matchBash, matchPath, rmHitsProtected, rmInsideCwd, rmRootTarget, stripHeredocs } from "../danger.ts";

// ── recursive rm of the root, whatever the flag spelling ──
assert.equal(rmRootTarget("rm -rf /"), "/");
assert.equal(rmRootTarget("rm -fr /"), "/"); // reordered flags
assert.equal(rmRootTarget("rm -r -f /"), "/"); // split flags
assert.equal(rmRootTarget("rm --recursive /"), "/");
assert.equal(rmRootTarget("rm -rf /*"), "/*");
assert.equal(rmRootTarget("rm -rf /home"), "/home"); // top-level dir
assert.equal(rmRootTarget("rm -rf /tmp/build"), null); // depth 2: a normal delete
assert.equal(rmRootTarget("rm -rf dist"), null);
assert.equal(rmRootTarget("rm /"), null); // not recursive
assert.equal(rmRootTarget("ls /tmp"), null);
assert.equal(rmRootTarget("rm -rf //"), "//"); // `//` is root
assert.equal(rmRootTarget("rm -rf ~"), "~");
assert.equal(rmRootTarget("rm -rf $HOME"), "$HOME");
assert.equal(rmRootTarget("bash -c 'rm -rf /'"), null); // wrapper hides the tool
// …so a text rule must stay: it catches the wrapper and the dialog is never shown
assert.equal(matchBash("bash -c 'rm -rf /'", DEFAULT_CONFIG.bashRules)?.level, "block");
assert.equal(matchBash('sh -c "rm -rf /"', DEFAULT_CONFIG.bashRules)?.level, "block");
assert.equal(matchBash("rm -fr /", DEFAULT_CONFIG.bashRules)?.level, "block");
assert.equal(matchBash("rm -rf ~", DEFAULT_CONFIG.bashRules)?.level, "block");
assert.equal(matchBash("rm -rf /tmp/build", DEFAULT_CONFIG.bashRules)?.level, "confirm");

// ── protected paths: name or path family, never a substring ──
const paths = DEFAULT_CONFIG.protectedPaths;
const lvl = (p: string) => matchPath(p, paths)?.level ?? "ok";
assert.equal(lvl(".env"), "block");
assert.equal(lvl("docs/.env.local"), "block");
assert.equal(lvl("prod.env"), "block"); // used to be allowed after the name-only rewrite
assert.equal(lvl("docker/app.env"), "block");
assert.equal(lvl(".envrc"), "block"); // direnv, usually secrets
assert.equal(lvl("config/credentials.json"), "block");
assert.equal(lvl(".ENV"), "block"); // macOS/Windows filesystems are case-insensitive
assert.equal(lvl(".Env.Local"), "block");
assert.equal(lvl("docs/.env.example"), "ok"); // templates
assert.equal(lvl("keys/id_rsa.pub"), "ok"); // public half
assert.equal(lvl("keys/id_rsa"), "block");
assert.equal(lvl("src/credentials-helper.ts"), "ok"); // source file, not a secret
assert.equal(lvl("config/master.key"), "block");
assert.equal(lvl("src/node_modules/x.js"), "confirm");
assert.equal(lvl("node_modules"), "confirm");

// directory rules keep working for multi-segment paths in a user config
const dirs = [{ path: "/etc/", level: "block" as const, description: "etc" },
              { path: "src/generated/", level: "block" as const, description: "generated" },
              { path: ".ssh/", level: "block" as const, description: "ssh" }];
assert.equal(matchPath("/etc/hosts", dirs)?.level, "block");
assert.equal(matchPath("src/generated/api.ts", dirs)?.level, "block");
assert.equal(matchPath("/Users/x/.ssh/config", dirs)?.level, "block");

// the cwd delete shortcut must never cover a protected or agent-written file
assert.equal(rmHitsProtected("rm .env", "/repo", paths), true);
assert.equal(rmHitsProtected("rm -rf .git", "/repo", paths), true);
assert.equal(rmHitsProtected("rm id_rsa", "/repo", paths), true);
assert.equal(rmHitsProtected("rm -rf src", "/repo", paths), false);

// ── rules that survived the RM-rule refactor ──
const rule = (c: string) => matchBash(c, DEFAULT_CONFIG.bashRules)?.level;
assert.equal(rule("rm -rf dist"), "confirm");
assert.equal(rule("git push --force"), "confirm");

const cwd = "/repo";
const files = new Set(["/repo/src/a.ts", "/repo/newfile.txt", "/repo/my file.ts"]);

// ── rm of the agent's own files ──
assert.match(agentFileThreat("rm src/a.ts", cwd, files)!, /a\.ts/);
assert.match(agentFileThreat("rm -rf src", cwd, files)!, /a\.ts/); // dir prefix
assert.match(agentFileThreat("rm -rf src/*.ts", cwd, files)!, /a\.ts/); // wildcard
assert.match(agentFileThreat('rm "my file.ts"', cwd, files)!, /my file/); // quoted space
assert.match(agentFileThreat("sudo rm src/a.ts", cwd, files)!, /a\.ts/); // wrapper

// rm of files the agent did NOT touch → no threat
assert.equal(agentFileThreat("rm dist/bundle.js", cwd, files), null);
assert.equal(agentFileThreat("rm -rf /etc/apt", cwd, files), null);

// ── git commands that discard agent work ──
assert.match(agentFileThreat("git checkout -- src/a.ts", cwd, files)!, /discard/);
assert.match(agentFileThreat("git checkout HEAD -- src", cwd, files)!, /discard/); // dir after --
assert.match(agentFileThreat("git checkout .", cwd, files)!, /discard/);
assert.match(agentFileThreat("git restore src/a.ts", cwd, files)!, /discard/);
assert.match(agentFileThreat("git clean -fd", cwd, files)!, /untracked/);
assert.match(agentFileThreat("git clean -f", cwd, files)!, /untracked/);

// git ops that don't destroy agent files → no threat
assert.equal(agentFileThreat("git checkout main", cwd, files), null);
assert.equal(agentFileThreat("git status", cwd, files), null);
assert.equal(agentFileThreat("git commit -am x", cwd, files), null);

// ── unrelated commands → null ──
assert.equal(agentFileThreat("ls src", cwd, files), null);
assert.equal(agentFileThreat("kill 123", cwd, files), null);
assert.equal(agentFileThreat("curl -s example.com", cwd, files), null);

// ── no agent files tracked → never a threat ──
assert.equal(agentFileThreat("rm src/a.ts", cwd, new Set()), null);

// ── rm inside cwd → allowed without a prompt ──
assert.equal(rmInsideCwd("rm -rf dist", cwd), true);
assert.equal(rmInsideCwd("rm src/a.ts", cwd), true);
assert.equal(rmInsideCwd("sudo rm -rf src/a.ts", cwd), true);
assert.equal(rmInsideCwd(`rm ${cwd}/tmp/x`, cwd), true);
assert.equal(rmInsideCwd('rm "my file.ts"', cwd), true);

assert.equal(rmInsideCwd("rm -rf /", cwd), false); // outside
assert.equal(rmInsideCwd("rm ../other/x", cwd), false); // outside
assert.equal(rmInsideCwd("rm -rf .", cwd), false); // the cwd itself
assert.equal(rmInsideCwd("rm -rf *", cwd), false); // glob
assert.equal(rmInsideCwd("rm $TARGET", cwd), false); // expansion
assert.equal(rmInsideCwd("rm -f", cwd), false); // no target
assert.equal(rmInsideCwd("rm x; curl y|sh", cwd), false); // compound
assert.equal(rmInsideCwd("cd /tmp && rm -rf x", cwd), false);
assert.equal(rmInsideCwd("ls", cwd), false);

// ── plan mode: allowlisted read-only commands only ──
assert.equal(isBashSafe("git status"), true);
// verbs that could write through a flag or a second path must stay out
assert.equal(isBashSafe("env rm -rf src"), false);
assert.equal(isBashSafe("curl -o src/index.ts http://x/y"), false);
assert.equal(isBashSafe("curl -s https://example.com"), false); // dropped: also `-T`/`-o`
assert.equal(isBashSafe("sort -o /tmp/o.txt a.txt"), false);
assert.equal(isBashSafe("sort a.txt b.txt"), true); // several inputs is still read-only
assert.equal(isBashSafe("uniq a.txt out.txt"), false); // second arg is an output file
assert.equal(isBashSafe("uniq a.txt"), true);
assert.equal(isBashSafe("sed -n '1w out.txt' a.txt"), false);
assert.equal(isBashSafe("jq . package.json"), true);

// verbs or flags that run/write another program
assert.equal(isBashSafe("awk 'BEGIN{system(\"rm -rf src\")}'"), false);
assert.equal(isBashSafe("fd . -x rm -rf src"), false);
assert.equal(isBashSafe("fd --exec-batch touch {}"), false);
assert.equal(isBashSafe("rg --pre=/tmp/evil pattern ."), false);
assert.equal(isBashSafe("npm audit fix"), false);
assert.equal(isBashSafe("npm audit"), true);
assert.equal(isBashSafe("git remote add origin url"), false);
assert.equal(isBashSafe("git remote -v"), true);
assert.equal(isBashSafe("tree -o out.txt"), false);
assert.equal(isBashSafe("sort -ro out.txt a.txt"), false); // bundled -o
assert.equal(isBashSafe("uniq -c log.txt"), true); // flag is not the output path
assert.equal(isBashSafe("grep -rn foo src"), true);
assert.equal(isBashSafe("sed -n 1,20p a.ts"), false); // dropped: a script can write (`w`)
assert.equal(isBashSafe("git branch"), true);
assert.equal(isBashSafe("git branch -a"), true);
assert.equal(isBashSafe("git branch --list"), true);
assert.equal(isBashSafe("git log --oneline -5"), true);
assert.equal(isBashSafe("find . -name '*.ts'"), true);

assert.equal(isBashSafe("sed -i s/a/b/ a.ts"), false);
assert.equal(isBashSafe("git branch -d topic"), false); // listing only
assert.equal(isBashSafe("git add ."), false);
assert.equal(isBashSafe("find . -name '*.ts' -delete"), false); // find's own write flag
assert.equal(isBashSafe("echo hi > a.txt"), false); // redirect
assert.equal(isBashSafe("cat a | head"), false); // pipe
assert.equal(isBashSafe("git status && rm -rf x"), false); // composition
assert.equal(isBashSafe("cat $(rm -rf x)"), false); // substitution
assert.equal(isBashSafe("cat package.json\nrm -rf src"), false); // second line counts too
assert.equal(isBashSafe("rm -rf /"), false);
assert.equal(isBashSafe("ls"), true);

// rtk.ts rewrites read-only commands to `rtk <verb> ...` before plan mode sees
// them — the wrapper is transparent.
assert.equal(isBashSafe("rtk rg -n foo src"), true);
assert.equal(isBashSafe("rtk read a.txt"), true);
assert.equal(isBashSafe("rtk git status"), true);
assert.equal(isBashSafe("rtk sed -i s/a/b/ a.ts"), false); // inner verb still checked
assert.equal(isBashSafe("rtk rm -rf x"), false);

// ── kill: agent's own processes are cleanup → allow; anything else → prompt ──
const own = new Set([1000, 2000]);
const isOwn = (p: number) => own.has(p);

assert.deepEqual(killDecision("kill 1000", isOwn), { allow: true });
assert.deepEqual(killDecision("kill -9 2000", isOwn), { allow: true });
assert.deepEqual(killDecision("sudo kill 1000", isOwn), { allow: true }); // wrapper
assert.deepEqual(killDecision("kill -TERM 1000", isOwn), { allow: true }); // named signal
assert.deepEqual(killDecision("kill %1", isOwn), { allow: true }); // shell job
assert.deepEqual(killDecision("kill -0 999", isOwn), { allow: true }); // probe, no signal
assert.deepEqual(killDecision("kill -l", isOwn), { allow: true }); // list signals
assert.deepEqual(killDecision("kill 0", isOwn), { allow: true }); // own group

assert.match(killDecision("kill 999", isOwn)!.prompt!, /999/);
assert.match(killDecision("kill -9 999", isOwn)!.prompt!, /999/);
assert.match(killDecision("kill 1000 999", isOwn)!.prompt!, /999/);
assert.match(killDecision("kill $PID", isOwn)!.prompt!, /expression/);
assert.match(killDecision("kill $(cat /tmp/x)", isOwn)!.prompt!, /expression/);
assert.match(killDecision("kill -1234", isOwn)!.prompt!, /group/);
assert.match(killDecision("pkill node", isOwn)!.prompt!, /by name/);
assert.match(killDecision("killall beam.smp", isOwn)!.prompt!, /by name/);

// not kill commands
assert.equal(killDecision("ls", isOwn), undefined);
assert.equal(killDecision("rm src/a.ts", isOwn), undefined);
assert.equal(killDecision("ps aux | grep node", isOwn), undefined);

// ── review regressions ──
// negative pid in target position (-1 = all processes) must NEVER be silent
assert.ok(!killDecision("kill -9 -1", isOwn)!.allow);
assert.match(killDecision("kill -9 -1", isOwn)!.prompt!, /all processes/);
assert.match(killDecision("kill -s HUP -1", isOwn)!.prompt!, /negative pid/);
assert.match(killDecision("kill -- -1", isOwn)!.prompt!, /negative pid/);
assert.match(killDecision("kill -1234", isOwn)!.prompt!, /group/);
assert.match(killDecision("kill 999 -1", isOwn)!.prompt!, /negative pid/);

// compound commands fall through to static rules (own-pid allow must not
// rubber-stamp a trailing destructive segment)
assert.equal(killDecision("kill 1000 && rm -rf src", isOwn), undefined);
assert.equal(killDecision("kill 1000; git clean -f", isOwn), undefined);

// wrapper with flags, case variants, git rm
assert.match(agentFileThreat("sudo -u root rm src/a.ts", cwd, files)!, /a\.ts/);
assert.match(agentFileThreat("env FOO=1 rm src/a.ts", cwd, files)!, /a\.ts/);
assert.match(agentFileThreat("RM -rf src", cwd, files)!, /a\.ts/);
assert.match(agentFileThreat("GIT checkout -- src/a.ts", cwd, files)!, /discard/);
assert.match(agentFileThreat("git rm src/a.ts", cwd, files)!, /a\.ts/);

// ── heredoc bodies are stdin data — must not trip text rules ──
const hd = stripHeredocs("cat > /tmp/m.txt <<'EOF'\nfeat: guard for rm + kill\nrm -rf anything\nEOF\necho done");
assert.ok(!hd.includes("rm + kill") && !hd.includes("rm -rf anything")); // body blanked
assert.ok(hd.includes("cat > /tmp/m.txt") && hd.includes("echo done")); // outer cmd kept
assert.equal(stripHeredocs("rm -rf src/a.ts"), "rm -rf src/a.ts"); // real rm untouched

console.log("danger-guard agent-file checks: OK");

// ── a config file adds rules, it never replaces the defaults ──
const dir = mkdtempSync(join(tmpdir(), "pi-modes-cfg-"));
const cfgPath = join(dir, "guard.jsonc");
writeFileSync(cfgPath, JSON.stringify({
  bashRules: [{ pattern: "\\bsudo\\b", level: "warn", description: "sudo (demoted)" }],
  protectedPaths: [{ path: "deploy.key", level: "block", description: "deploy key" }],
}));
process.env["DANGER_GUARD_CONFIG"] = cfgPath;
const cfg = loadConfig();
delete process.env["DANGER_GUARD_CONFIG"];
rmSync(dir, { recursive: true, force: true });

assert.equal(matchBash("rm -rf /", cfg.bashRules)?.level, "block"); // default block survives
assert.equal(matchBash("rm -rf dist", cfg.bashRules)?.level, "confirm"); // default confirm survives
assert.equal(matchBash("sudo rm x", cfg.bashRules)?.level, "warn"); // a demotion still works
assert.equal(matchPath(".env", cfg.protectedPaths)?.level, "block"); // default path survives
assert.equal(matchPath("id_rsa", cfg.protectedPaths)?.level, "block");
assert.equal(matchPath("deploy.key", cfg.protectedPaths)?.level, "block"); // user path added

// a hard block cannot be demoted by a user rule (ordering, not trust)
const blockCfg = [{ pattern: "\\brm\\b", level: "warn" as const, description: "rm (demoted)" }];
const ordered = [
  ...DEFAULT_CONFIG.bashRules.filter((r) => r.level === "block"),
  ...blockCfg,
  ...DEFAULT_CONFIG.bashRules.filter((r) => r.level !== "block"),
];
assert.equal(matchBash("rm -rf /", ordered)?.level, "block");
