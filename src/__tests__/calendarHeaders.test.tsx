import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import { calendarLocale, CALENDAR_VIEWS } from "../lib/calendarLocale";

afterEach(cleanup);

const headers = (view: string) => {
  const { container } = render(
    <FullCalendar plugins={[dayGridPlugin, timeGridPlugin]} initialView={view} initialDate="2026-11-10" headerToolbar={false} locale={calendarLocale("EN")} views={CALENDAR_VIEWS} />
  );
  return [...container.querySelectorAll(".fc-col-header-cell-cushion")].map((el) => el.textContent);
};

describe("calendar column headers", () => {
  it("are weekdays alone in the month view, whose columns hold several dates", () => {
    expect(headers("dayGridMonth")).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });

  it("carry the day in the week view", () => {
    expect(headers("timeGridWeek")[0]).toMatch(/9/);
  });
});
