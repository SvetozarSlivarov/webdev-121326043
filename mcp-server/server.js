const readline = require('node:readline');
const fs = require('node:fs');
const path = require('node:path');
const { bookingTools, runBookingTool } = require('./booking-tools');

const sessionToken = process.env.HALL_SESSION_TOKEN;
let services;

const lectures = JSON.parse(fs.readFileSync(path.join(__dirname, 'lectures.json'), 'utf8'));

function send(reply) {
  process.stdout.write(JSON.stringify(reply) + '\n');
}

function textResult(id, text, isError) {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text }],
      isError,
    },
  };
}

const tools = [
  {
    name: 'find_lecture',
    description:
      'Return the title and topics of one course lecture by its number, 1 to 12. Use it when asked what a lecture covers.',
    inputSchema: {
      type: 'object',
      properties: {
        number: {
          type: 'integer',
          description: 'Lecture number, 1 to 12',
        },
      },
      required: ['number'],
    },
  },
  {
    name: 'list_lectures',
    description:
      'List the number and title of every course lecture. Use it when asked what the course covers.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  ...bookingTools,
];

async function handle(msg) {
  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: msg.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'lectures', version: '0.1.0' },
      },
    };
  }

  if (msg.method === 'notifications/initialized') {
    return null;
  }

  if (msg.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      result: { tools },
    };
  }

  if (msg.method === 'tools/call') {
    const name = msg.params?.name;
    const args = msg.params?.arguments || {};

    if (name === 'find_lecture') {
      const lecture = lectures.find((item) => item.number === args.number);
      if (!lecture) {
        return textResult(
          msg.id,
          `There is no lecture ${args.number}. The course has lectures 1 to 12.`,
          true,
        );
      }
      return textResult(
        msg.id,
        `Lecture ${lecture.number}: ${lecture.title}. Topics: ${lecture.topics}`,
        false,
      );
    }

    if (name === 'list_lectures') {
      return textResult(
        msg.id,
        lectures.map((lecture) => `${lecture.number}. ${lecture.title}`).join('\n'),
        false,
      );
    }

    const tool = bookingTools.find((item) => item.name === name);
    if (tool) {
      try {
        if (sessionToken && !services) {
          const { openApplication } = require('../src/application');
          services = await openApplication();
        }
        const result = await runBookingTool(tool, args, services, sessionToken);
        const content = result.ok ? result.value : { code: result.code, message: result.message };
        return textResult(msg.id, JSON.stringify(content), !result.ok);
      } catch {
        return textResult(msg.id, 'The booking tool could not complete the request.', true);
      }
    }

    return {
      jsonrpc: '2.0',
      id: msg.id,
      error: { code: -32602, message: `Unknown tool: ${name}` },
    };
  }

  if (msg.id !== undefined) {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      error: { code: -32601, message: `Unknown method: ${msg.method}` },
    };
  }

  return null;
}

const lines = readline.createInterface({ input: process.stdin });
let pending = Promise.resolve();

async function processLine(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
    return;
  }
  if (
    !message ||
    typeof message !== 'object' ||
    message.jsonrpc !== '2.0' ||
    typeof message.method !== 'string'
  ) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
    return;
  }
  try {
    const reply = await handle(message);
    if (reply) send(reply);
  } catch {
    if (message.id !== undefined) {
      send({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: 'Internal error' } });
    }
  }
}

lines.on('line', (line) => {
  pending = pending.then(() => processLine(line));
});
lines.on('close', () => {
  pending
    .then(() => services?.close())
    .catch(() => {
      process.exitCode = 1;
    });
});
