import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** One step of a page's setup guide. `shot` names a screenshot in public/help (made by scripts/help-shots.mjs). */
export interface HelpStep {
  title: string;
  body: ReactNode;
  shot?: { file: string; alt: string };
}

export interface PageHelp {
  title: string;
  summary: ReactNode;
  steps: HelpStep[];
}

const shot = (file: string, alt: string) => ({ file: `/help/${file}.webp`, alt });

const board: PageHelp = {
  title: 'Board',
  summary:
    'Decisions your agents propose wait here for you. Only a person can accept one; accepted decisions are what every agent recalls.',
  steps: [
    {
      title: 'Connect an agent first',
      body: (
        <>
          Open <Link to="/app/connect">Connect</Link>, pick your agent and paste its setup. Once connected, the agent proposes decisions
          here with its <code>remember</code> tool.
        </>
      ),
    },
    {
      title: 'Review what is proposed',
      body: (
        <>
          New proposals land in the <b>Proposed</b> column. Each card shows the decision, its tags and which agent proposed it.
        </>
      ),
      shot: shot('board-1', 'The board with the Proposed column outlined'),
    },
    {
      title: 'Accept or reject it',
      body: (
        <>
          <b>Accept</b> makes it a team decision that every agent recalls. <b>Reject</b> asks for a reason, which is kept. Open a card to
          edit it before accepting.
        </>
      ),
      shot: shot('board-2', 'A proposed card with its Accept and Reject buttons outlined'),
    },
    {
      title: 'Add a decision yourself',
      body: (
        <>
          Click <b>Remember</b> to write one by hand. To change an accepted decision later, use <b>Supersede</b> on its card: the old one
          retires when you accept the new one.
        </>
      ),
      shot: shot('board-3', 'The Remember button outlined at the top of the board'),
    },
  ],
};

const timeline: PageHelp = {
  title: 'Timeline',
  summary: 'Every change to this project’s memory, newest first: who proposed, accepted, rejected or changed each decision.',
  steps: [
    {
      title: 'Read the history',
      body: 'Each row is one event, with the decision, what happened and whether an agent or a person did it.',
      shot: shot('timeline-1', 'The list of events on the Timeline'),
    },
    {
      title: 'Filter it',
      body: (
        <>
          Use the <b>status</b>, <b>tag</b> and <b>source</b> filters to see, for example, only what one agent proposed.
        </>
      ),
      shot: shot('timeline-2', 'The status, tag and source filters outlined'),
    },
    {
      title: 'Handle requests to forget',
      body: 'When an agent asks to forget a decision, the request shows here and on the Board. Only you can forget it, and you can restore it later.',
    },
  ],
};

const architecture: PageHelp = {
  title: 'Architecture',
  summary: (
    <>
      Short notes on your stack, conventions and constraints. Agents read them with <code>get_architecture</code> before they plan work.
    </>
  ),
  steps: [
    {
      title: 'Add a note',
      body: (
        <>
          Click <b>New note</b>, pick a section such as Stack or Conventions, and write a short, factual note.
        </>
      ),
      shot: shot('architecture-1', 'The New note button outlined'),
    },
    {
      title: 'Keep notes short and current',
      body: 'Notes are grouped by section. Edit one with its pencil button when something changes, so agents never work from an old rule.',
      shot: shot('architecture-2', 'Architecture notes grouped by section'),
    },
  ],
};

const search: PageHelp = {
  title: 'Search',
  summary: 'Find decisions and notes by their words, status and tags. It is the same search agents use when they recall.',
  steps: [
    {
      title: 'Type what you are looking for',
      body: 'Words match titles, bodies and tags; the matching words are highlighted in the results.',
      shot: shot('search-1', 'The search box outlined'),
    },
    {
      title: 'Narrow it down',
      body: 'Click a status or tag below the box to filter. Click it again to remove the filter.',
      shot: shot('search-2', 'The status and tag filters outlined'),
    },
  ],
};

const connect: PageHelp = {
  title: 'Connect',
  summary: 'Give an AI agent this project’s memory. Do it once per agent, per project.',
  steps: [
    {
      title: 'Pick your agent',
      body: 'Choose Claude Code, Codex, Cursor or another agent. The setup below changes to match it.',
      shot: shot('connect-1', 'The list of agents outlined'),
    },
    {
      title: 'Copy the setup and run or paste it',
      body: 'Click Copy, then run the command in a terminal or paste it into the file the page names.',
      shot: shot('connect-2', 'The setup snippet and its Copy button outlined'),
    },
    {
      title: 'Restart the agent',
      body: 'Agents read their settings when they start, so close and reopen it, or start a new session.',
    },
    {
      title: 'Check that it works',
      body: (
        <>
          Ask the agent to remember a decision, for example “Remember that we show all dates in UTC”. It appears on the{' '}
          <Link to="/app/board">Board</Link>; accept it, then ask in a new chat what you decided.
        </>
      ),
    },
  ],
};

const servers: PageHelp = {
  title: 'MCP servers',
  summary: 'One list of MCP servers for every agent on this computer. Edit it here, then sync it into Claude Code, Codex and Cursor.',
  steps: [
    {
      title: 'Add a server',
      body: (
        <>
          Click <b>Add server</b> and pick a preset, or <b>Custom server</b> for anything else. To reuse servers an agent already has, click{' '}
          <b>Import</b>.
        </>
      ),
      shot: shot('servers-1', 'The Add server and Import buttons outlined'),
    },
    {
      title: 'Put secrets in secrets.env',
      body: (
        <>
          Servers refer to secrets as <code>{'$' + '{NAME}'}</code>. Put the values in <code>~/.keelson/secrets.env</code> as{' '}
          <code>NAME=value</code> lines and make it private with <code>chmod 600 ~/.keelson/secrets.env</code>. The page shows which names
          are missing, never their values.
        </>
      ),
      shot: shot('servers-2', 'A server in the list, with its agents'),
    },
    {
      title: 'Review and sync',
      body: (
        <>
          Click <b>Review sync</b>. The preview lists what will be added, updated or removed in each agent’s config. Untick an agent to
          leave it alone, then click <b>Write</b>.
        </>
      ),
      shot: shot('servers-3', 'The Review sync button outlined'),
    },
    {
      title: 'Restart each agent',
      body: 'Agents load MCP servers when they start, so restart them after a sync.',
    },
  ],
};

const skills: PageHelp = {
  title: 'Skills',
  summary: 'Keep each skill in one folder and link it into every agent, so editing it once updates it everywhere.',
  steps: [
    {
      title: 'Add a skill folder',
      body: (
        <>
          Paste the full path of a folder that holds one sub-folder per skill, each with a <code>SKILL.md</code>, and click{' '}
          <b>Add folder</b>.
        </>
      ),
      shot: shot('skills-1', 'The Add a skill folder field outlined'),
    },
    {
      title: 'Check what will be shared',
      body: 'Each skill is listed with the agents it goes to. Folders without a SKILL.md are listed as not shared, with the reason.',
      shot: shot('skills-2', 'The list of skills found in the folder'),
    },
    {
      title: 'Review and sync',
      body: (
        <>
          Click <b>Review sync</b>, check the links it will create, then click <b>Write</b>. Start a new agent session to pick up new
          skills.
        </>
      ),
      shot: shot('skills-3', 'The Review sync button outlined'),
    },
  ],
};

const rulewarden: PageHelp = {
  title: 'Rulewarden',
  summary: (
    <>
      Rules that are checked on every commit, for people and AI agents: no secrets, no <code>.env</code> files, agents kept out of CI, and
      your own rules. The rules live in a <code>rulewarden.yaml</code> in each git repo.
    </>
  ),
  steps: [
    {
      title: 'Open a folder with git repos',
      body: (
        <>
          This page works on the folder Keelson has open. Open your repo, or a folder that holds your repos: <b>File → Open Project…</b> (
          <kbd>Ctrl</kbd>+<kbd>O</kbd>), or the <b>Open a project folder</b> button. The folder itself and the git repos directly inside it
          are listed.
        </>
      ),
      shot: shot('rulewarden-1', 'The message shown when the open folder has no git repos, with the Open a project folder button outlined'),
    },
    {
      title: 'Pick the repository',
      body: (
        <>
          Choose the repo under <b>Repository</b>. Repos without rules yet are marked <i>(not set up)</i>.
        </>
      ),
      shot: shot('rulewarden-2', 'The Repository picker outlined'),
    },
    {
      title: 'Set up Rulewarden',
      body: (
        <>
          Click <b>Set up Rulewarden</b>. It creates <code>rulewarden.yaml</code> in the repo with the built-in rules that suit every repo
          switched on.
        </>
      ),
      shot: shot('rulewarden-3', 'The Set up Rulewarden button outlined'),
    },
    {
      title: 'Choose the rules',
      body: (
        <>
          Built-in rules are grouped by category: Security, Agent guardrails, Tests, Code quality, Size limits, and Git and docs. Switch
          each on or off, or click <b>Turn all rules on</b>. Rules that depend on the project, such as size limits, start off. Click{' '}
          <b>Add a rule</b> for your own, such as banning a package. Each change is saved to <code>rulewarden.yaml</code> at once.
        </>
      ),
      shot: shot('rulewarden-4', 'The Turn all rules on button and the Security rules outlined'),
    },
    {
      title: 'Check every commit',
      body: (
        <>
          Copy the git hook command and run it in the repo folder. From then on, a commit that breaks a rule is stopped. Commit{' '}
          <code>rulewarden.yaml</code> yourself: agents are not allowed to change it.
        </>
      ),
      shot: shot('rulewarden-5', 'The git hook command and its Copy button outlined'),
    },
    {
      title: 'Let agents check their own work',
      body: (
        <>
          Click <b>Add to my agents</b>, then <b>Review sync</b> on <Link to="/app/servers">MCP servers</Link>. Agents can then read the
          rules before they edit and check their changes before they finish. Codex needs its own command, shown on the page.
        </>
      ),
      shot: shot('rulewarden-6', 'The Add to my agents button outlined'),
    },
  ],
};

const settings: PageHelp = {
  title: 'Settings',
  summary: 'Back up this project or move it to another browser.',
  steps: [
    { title: 'Export', body: 'Download every decision, note and history entry as one JSON file. Treat it as private.' },
    { title: 'Import', body: 'Load an exported file to restore a project or move it here.' },
  ],
};

const PAGES: Record<string, PageHelp> = {
  '/app/board': board,
  '/app/timeline': timeline,
  '/app/architecture': architecture,
  '/app/search': search,
  '/app/connect': connect,
  '/app/servers': servers,
  '/app/skills': skills,
  '/app/rulewarden': rulewarden,
  '/app/settings': settings,
};

/** The guide for the page at `pathname`, if it has one. */
export function helpFor(pathname: string): PageHelp | undefined {
  return PAGES[pathname.replace(/\/+$/, '')];
}
