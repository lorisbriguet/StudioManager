// Runs Node with the clock on 1 January of next year, 10:00. The weekly job
// (dependency-audit.yml) runs the tests this way, so one that only passes in
// the year it was written shows up before the year ends:
//   NODE_OPTIONS="--import ./scripts/next-year-clock.mjs" npx vitest run
const RealDate = globalThis.Date;
const start = new RealDate(new RealDate().getFullYear() + 1, 0, 1, 10);
const offset = start.getTime() - RealDate.now();

globalThis.Date = class Date extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...args);
  }
  static now() {
    return RealDate.now() + offset;
  }
};
