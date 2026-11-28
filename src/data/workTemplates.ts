// Ready-made work tools for common office tasks. Each is a small pipeline:
// inputs -> AI steps -> output. Users can run them as-is, or edit any step.
// {{inputId}} inserts an input; {{step:stepId}} inserts an earlier step's result.

export type InputType = 'text' | 'longtext' | 'select';
export interface ToolInput { id: string; label: string; type: InputType; placeholder?: string; options?: string[]; sample?: string }
export interface ToolStep { id: string; title: string; prompt: string }
export interface WorkToolSpec {
  name: string;
  description: string;
  icon: string;
  color: string;
  inputs: ToolInput[];
  steps: ToolStep[];
  /** shown when the tool runs offline (no AI connected) so demos still work */
  sampleOutput?: string;
}

export const WORK_TEMPLATES: (WorkToolSpec & { key: string; keywords: RegExp })[] = [
  {
    key: 'meeting',
    keywords: /meeting|notes|minutes|action item|follow.?up|standup|call/i,
    name: 'Meeting notes to action items',
    description: 'Paste rough notes. Get a clean action list with owners and dates, plus a follow-up email ready to send.',
    icon: 'assistants', color: '#4F7BFF',
    inputs: [
      { id: 'notes', label: 'Meeting notes', type: 'longtext', placeholder: 'Paste your notes, a transcript, or bullet points',
        sample: 'Q1 launch sync - Priya, Marcus, Dana\n- landing page copy still not final, Priya to finish by Fri\n- Marcus said pricing page needs legal review, will ping legal Monday\n- Dana: beta signups at 340, want 500 before launch\n- decided to push launch from Jan 15 to Jan 22\n- need someone to own the launch email - Dana volunteered\n- next sync Thursday' },
      { id: 'audience', label: 'Who gets the follow-up email?', type: 'text', placeholder: 'e.g. the attendees, my manager', sample: 'the attendees' },
    ],
    steps: [
      { id: 'actions', title: 'Pull out decisions and action items',
        prompt: 'From these meeting notes, list:\n1. Decisions made (one line each).\n2. Action items as a markdown table with columns: Owner | Task | Due date. Use "Unassigned" or "No date" when the notes do not say.\nDo not invent anything that is not in the notes.\n\nNotes:\n{{notes}}' },
      { id: 'email', title: 'Draft the follow-up email',
        prompt: 'Write a short, friendly follow-up email to {{audience}} summarising this meeting. Include a subject line, the decisions, and the action items with owners and dates. Under 180 words.\n\nSummary:\n{{step:actions}}' },
    ],
    sampleOutput: '### Decisions\n- Launch moves from Jan 15 to Jan 22.\n- Dana owns the launch email.\n\n### Action items\n| Owner | Task | Due date |\n|---|---|---|\n| Priya | Finish landing page copy | Fri |\n| Marcus | Send pricing page to legal | Mon |\n| Dana | Grow beta signups from 340 to 500 | Before launch |\n| Dana | Write launch email | No date |\n\n### Follow-up email\n**Subject:** Q1 launch sync recap and next steps\n\nHi all,\n\nThanks for today. We agreed to move launch to **Jan 22**.\n\n- Priya: landing page copy by Friday\n- Marcus: pricing page to legal on Monday\n- Dana: beta signups to 500, and the launch email\n\nNext sync is Thursday.',
  },
  {
    key: 'reply',
    keywords: /email|reply|respond|inbox|draft|message|customer|client/i,
    name: 'Email reply drafter',
    description: 'Paste an email you received and say what you want to tell them. Get a polished reply in the tone you pick.',
    icon: 'social', color: '#9B5CFF',
    inputs: [
      { id: 'email', label: 'Email you received', type: 'longtext', placeholder: 'Paste the email',
        sample: 'Hi, we were promised the report by Monday and still have nothing. This is the second delay. Can you tell me what is going on? - Laura' },
      { id: 'point', label: 'What do you want to say?', type: 'text', placeholder: 'e.g. apologise, report ships Thursday, offer a call',
        sample: 'apologise, data source broke, report ships Thursday 10am, offer a 15 min call' },
      { id: 'tone', label: 'Tone', type: 'select', options: ['Warm and professional', 'Formal', 'Short and direct', 'Friendly'], sample: 'Warm and professional' },
    ],
    steps: [
      { id: 'draft', title: 'Write the reply',
        prompt: 'Write a reply to the email below. Tone: {{tone}}. It must say: {{point}}. Keep it under 150 words, no filler, include a subject line starting with "Re:". Do not promise anything that is not in the points above.\n\nEmail:\n{{email}}' },
    ],
    sampleOutput: '**Subject:** Re: Report delay\n\nHi Laura,\n\nYou are right to push on this, and I am sorry for the second delay. One of our data sources broke last week and we chose to fix it rather than send you numbers we could not stand behind.\n\nThe report will be in your inbox by **Thursday at 10am**. If it helps, I am happy to walk you through it on a 15-minute call. Just send a time that works.\n\nThanks for your patience,',
  },
  {
    key: 'expenses',
    keywords: /invoice|receipt|expense|bill|reimburs|spend|purchase|vendor/i,
    name: 'Receipts to expense table',
    description: 'Paste receipt or invoice text. Get a clean expense table with categories and a total, ready for a spreadsheet.',
    icon: 'business', color: '#2DD4BF',
    inputs: [
      { id: 'receipts', label: 'Receipt or invoice text', type: 'longtext', placeholder: 'Paste one or more receipts',
        sample: 'Uber 11/03 $23.40 airport to hotel\nMarriott Downtown 11/03-11/05 2 nights $412.18\nDelta 11/03 checked bag $35\nLunch w/ client Acme - Tavern 11/04 $86.20\nStaples 11/06 printer toner $64.99' },
      { id: 'categories', label: 'Categories to use', type: 'text', placeholder: 'e.g. Travel, Meals, Lodging, Supplies', sample: 'Travel, Lodging, Meals, Office supplies' },
    ],
    steps: [
      { id: 'table', title: 'Build the expense table',
        prompt: 'Turn the receipts below into a markdown table with columns: Date | Vendor | Description | Category | Amount. Use only these categories: {{categories}}. Amounts as numbers with 2 decimals. After the table, add a line "Total: $X" and a short list of any line you were unsure about.\n\nReceipts:\n{{receipts}}' },
    ],
    sampleOutput: '| Date | Vendor | Description | Category | Amount |\n|---|---|---|---|---|\n| 11/03 | Uber | Airport to hotel | Travel | 23.40 |\n| 11/03 | Marriott Downtown | 2 nights, 11/03 to 11/05 | Lodging | 412.18 |\n| 11/03 | Delta | Checked bag | Travel | 35.00 |\n| 11/04 | Tavern | Client lunch, Acme | Meals | 86.20 |\n| 11/06 | Staples | Printer toner | Office supplies | 64.99 |\n\n**Total: $621.77**\n\nNothing flagged as uncertain.',
  },
  {
    key: 'status',
    keywords: /status|weekly|report|update|progress|summary|manager/i,
    name: 'Weekly status report',
    description: 'Dump what you did this week in any order. Get a tidy update your manager can read in 30 seconds.',
    icon: 'research', color: '#FF9A3D',
    inputs: [
      { id: 'notes', label: 'What happened this week', type: 'longtext', placeholder: 'Bullets, half sentences, anything',
        sample: 'closed 3 support escalations\nonboarding doc 80% done\nwaiting on IT for SSO test env (asked 2x)\nhired contractor for data cleanup starts mon\nQBR deck draft sent to Sam\nnext week: finish onboarding doc, SSO testing if env ready' },
      { id: 'reader', label: 'Who reads it?', type: 'text', placeholder: 'e.g. my manager, the leadership team', sample: 'my manager' },
    ],
    steps: [
      { id: 'report', title: 'Write the update',
        prompt: 'Write a weekly status update for {{reader}} from these notes. Sections: **Done**, **In progress**, **Blocked** (say who or what it is waiting on), **Next week**. One line per item, plain language, no buzzwords. Add one sentence at the top summarising the week.\n\nNotes:\n{{notes}}' },
    ],
    sampleOutput: 'Solid week: escalations cleared and the QBR deck is with Sam; SSO testing is stuck on IT.\n\n**Done**\n- Closed 3 support escalations\n- Sent QBR deck draft to Sam\n- Hired a contractor for data cleanup (starts Monday)\n\n**In progress**\n- Onboarding doc, about 80% done\n\n**Blocked**\n- SSO test environment, waiting on IT (asked twice)\n\n**Next week**\n- Finish the onboarding doc\n- Start SSO testing once the environment is ready',
  },
  {
    key: 'feedback',
    keywords: /feedback|survey|review|complain|nps|ticket|sentiment|theme/i,
    name: 'Customer feedback sorter',
    description: 'Paste survey answers, reviews or tickets. Get the main themes, how often each comes up, and the top fixes.',
    icon: 'models', color: '#FF4D8A',
    inputs: [
      { id: 'feedback', label: 'Feedback (one per line)', type: 'longtext', placeholder: 'Paste comments, reviews or ticket summaries',
        sample: 'love the product but setup took forever\ncheckout crashed twice on mobile\nsupport was fast and kind\nsetup instructions are confusing\nwish there was a dark mode\napp keeps logging me out on phone\ngreat value for the price\nonboarding emails were helpful' },
    ],
    steps: [
      { id: 'themes', title: 'Group into themes',
        prompt: 'Group the feedback below into themes. Output a markdown table: Theme | Count | Sentiment (positive / negative / mixed) | Example quote. Sort by count, highest first. Then list the top 3 fixes that would remove the most negative feedback, one line each.\n\nFeedback:\n{{feedback}}' },
    ],
    sampleOutput: '| Theme | Count | Sentiment | Example quote |\n|---|---|---|---|\n| Setup and onboarding | 3 | Mixed | "setup instructions are confusing" |\n| Mobile reliability | 2 | Negative | "checkout crashed twice on mobile" |\n| Support quality | 1 | Positive | "support was fast and kind" |\n| Value | 1 | Positive | "great value for the price" |\n| Feature requests | 1 | Mixed | "wish there was a dark mode" |\n\n**Top 3 fixes**\n1. Rewrite the setup instructions as a short checklist.\n2. Fix mobile checkout crashes.\n3. Stop mobile sessions from expiring so often.',
  },
];

export const templateByKey = (key: string) => WORK_TEMPLATES.find(t => t.key === key);
