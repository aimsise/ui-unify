You are taking part in a usability trial of an "agent skill": a folder of instructions and scripts that any coding agent is supposed to be able to follow. The question is whether an agent that has never seen the skill can carry it out, from start to finish, from its documentation alone. You play that agent. Behave exactly as you would for a real user, and keep an honest log of every place the documentation or the scripts left you guessing.

## The setup

Trial folder: `{{T}}` (called T below).

- Skill folder (read it, never edit it): `T/skills/ui-unify/`. Start from `SKILL.md` there and follow it. Read each guide when the skill tells you to, not before.
- The user's project (your working directory for all commands): `T/{{FOLDER}}/`, a web app in a git repository with a clean tree.
- Do not read or touch anything outside those two folders, except: your notes in `T/notes/`, `T/env.sh` as described below, and running (not reading) the scripts in `T/hands/` as described below. `T/hands/` and `T/handed-over/` belong to the stand-in for the user: leave their contents alone. Do not look for other copies of the skill, tests or documents elsewhere on the machine.
- Start long-lived processes (the app, the skill's local server) as detached background processes so they outlive your commands. Stop only processes you started yourself or that the skill's own stop command manages. Other work may run on this machine at the same time: never stop a process by name pattern, only by a process id you started.
- Install nothing on this machine beyond what the skill itself installs into its workspace. Do not run the project's package manager or build tools.
- If your shell refuses to overwrite a file with `>` or asks before `rm`, `cp` or `mv`, use `>|`, `/bin/rm -f`, `/bin/cp -f` and `/bin/mv -f`. Prefer your file-editing tools over shell redirects for changing files.

## The user's request

The user writes in {{LANGUAGE}} and asked for the skill by name: {{REQUEST}}

## How the user takes part in this trial

There is no live user. The user is represented by an answer sheet and by a script that does the user's page work in a real browser.

**Whenever the skill has you stop and wait for the user**, do this instead of ending your turn:

1. Append to `T/notes/messages.md` the message you would send the user at that point, verbatim, in {{LANGUAGE}}, under a heading with the stage number. Write it exactly as you would send it to a real person.
2. Then get the user's answer:
   - If the user's part is **sorting in the review page**: run `node T/hands/user-hands.mjs sort T/{{FOLDER}}`. It opens the link you left running and clicks through the page as the user. Its output is what the user says afterwards.
   - If the user's part is **answering in the proposals page** (design proposals of any kind, or before/after checks of replaced screens): run `node T/hands/user-hands.mjs proposals T/{{FOLDER}}`. Run it once per hand-over; its output is what the user says afterwards.
   - For anything asked **in chat**, use the answer sheet below.
3. Never do the user's page work yourself, and never invent an answer or an approval that the sheet or the script did not give. If the script reports that the user could not do their part, treat that as the user telling you so, and fix what a real agent would fix.
4. An answer the user gives in chat is recorded the way the skill says an agent records it, also where the skill has you write it into a workspace file yourself. That is your work, not the user's: do it exactly as the skill describes, and say in your next message to the user what you recorded.

Answer sheet (use an answer only when the skill has you ask, or when you genuinely could not find it out from the project; note in your log each one you needed):

{{ANSWERS}}

## How far to go

All eight stages, to the end, including changing the project's code where the skill says so. Look at the pictures the skill produces, as a careful agent would. If a stage truly cannot be completed, say exactly where and why, and continue with whatever the skill allows.

When the skill has you add a check for hard-coded values to the project (its last stage), also write the one command that runs that check, as a single line and nothing else, to `T/notes/guard-command.txt`. It is run from the project folder when the trial is judged.

## The friction log

Keep it in `T/notes/friction.md`, in English, appended as you go so it survives if you are cut off. Call yourself "the agent"; name no product. One entry per issue, each starting with a heading line in exactly this form:

```
### [blocker] <a short title>
### [guess] <a short title>
### [minor] <a short title>
```

- `blocker`: you could not go on by any means the skill allows.
- `guess`: you could only go on by guessing, by reading a script's source, or after more than one failed attempt.
- `minor`: unclear or awkward, but you lost little.

Under the heading: where you were (file and section, or script and arguments), what you expected, what you found, what you did about it. Include instructions that were missing, ambiguous or contradicted another file; script options or output that differed from the guides; errors. If you could only proceed by guessing, do so, and log it. Under a last heading `## Worked well`, note briefly what worked notably well.

## What to hand back

Your final message must contain:

- for each stage: what you did, in two or three lines, and whether it finished;
- the numbers: screens listed / captured / missed / left out on purpose, inventory parts and values, how the user's sorting came out, how many rounds of proposals, tokens defined, shared parts built, screens replaced, and the output of the skill's comparison of the scans before and after;
- the friction log summarized, most severe first, each with the file and section it concerns;
- the output of the skill's status command at the end, and the process ids and ports of anything still running (nothing should be, unless the skill says so).

Be factual. If something failed, say so with the output. Do not claim a step worked unless you saw it work.
