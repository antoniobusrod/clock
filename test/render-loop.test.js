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

function createBrowser() {
  const frames = new Map();
  let nextFrameId = 1;
  let dateUpdates = 0;

  const canvasContext = new Proxy({}, { get: () => () => {} });
  const canvas = { width: 0, height: 0, getContext: () => canvasContext };

  const window = {
    innerWidth: 800,
    innerHeight: 600,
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
