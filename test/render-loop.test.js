'use strict';
// clock.js is a browser script with globals, so it runs inside a vm context
// with stubbed window, canvas and jQuery. requestAnimationFrame is a manual
// queue: each tick runs the callbacks scheduled so far, which lets the tests
// count how many render loops are alive.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CLOCK_SOURCE = fs.readFileSync(
  path.join(__dirname, '..', 'javascripts', 'clock.js'),
  'utf8'
);

function createBrowser({ innerWidth = 800, innerHeight = 600 } = {}) {
  const frames = new Map();
  let nextFrameId = 1;
  let dateUpdates = 0;
  const fonts = [];

  const canvasContext = new Proxy({}, {
    get: () => () => {},
    set: (target, property, value) => {
      if (property === 'font') fonts.push(value);
      return true;
    },
  });
  const canvas = { width: 0, height: 0, getContext: () => canvasContext };

  const window = {
    innerWidth,
    innerHeight,
    clearInterval: () => {},
  };
  const context = vm.createContext({
    window,
    document: { getElementById: () => canvas },
    $: () => ({ html: () => { dateUpdates++; } }),
    Date,
    Math,
    requestAnimationFrame(callback) {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
  });
  vm.runInContext(CLOCK_SOURCE, context);

  return {
    window,
    pendingFrames: () => frames.size,
    dateUpdates: () => dateUpdates,
    fonts: () => fonts,
    tick() {
      const due = [...frames.values()];
      frames.clear();
      due.forEach((callback) => callback());
    },
  };
}

test('load starts exactly one render loop', () => {
  // Given
  const browser = createBrowser();

  // When
  browser.window.onload();
  browser.tick();
  browser.tick();

  // Then
  assert.strictEqual(browser.pendingFrames(), 1);
});

test('resize replaces the render loop instead of adding one', () => {
  // Given
  const browser = createBrowser();
  browser.window.onload();
  browser.tick();

  // When
  browser.window.onresize();
  browser.tick();

  // Then
  assert.strictEqual(browser.pendingFrames(), 1);
});

test('repeated resizes keep a single render loop and one date update per frame', () => {
  // Given
  const browser = createBrowser();
  browser.window.onload();

  // When
  for (let i = 0; i < 20; i++) {
    browser.window.onresize();
  }
  const updatesBefore = browser.dateUpdates();
  browser.tick();

  // Then
  assert.strictEqual(browser.pendingFrames(), 1);
  assert.strictEqual(browser.dateUpdates() - updatesBefore, 1);
});

test('number font grows with the window', () => {
  // Given
  const small = createBrowser({ innerWidth: 600, innerHeight: 500 });
  const large = createBrowser({ innerWidth: 3000, innerHeight: 2000 });

  // When
  small.window.onload();
  large.window.onload();

  // Then
  assert.strictEqual(small.fonts()[0], '24px sans-serif');
  assert.strictEqual(large.fonts()[0], '96px sans-serif');
});
