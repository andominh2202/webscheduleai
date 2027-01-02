import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';
import { toVnDateString } from '@/lib/timezone';
import { formatIsoToVnDate } from '@/lib/date-time-validation';

const HTML_TAG_RE = /<[^>]*>/g;
const MAX_HITS_PER_GROUP = 5;

export async function GET(req: NextRequest) {
  try {
    const userId = await requireAuth();
    const q = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();

    if (!q) {
      return NextResponse.json({
        courses: [],
        sessions: [],
        notes: [],
        assignments: [],
        exams: [],
      });
    }

    const [courses, allSessions, assignments, exams] = await Promise.all([
      prisma.course.findMany({
        where: { userId },
        select: {
          id: true,
          name: true,
          courseCode: true,
          instructor: true,
          color: true,
        },
      }),
      prisma.courseSession.findMany({
        where: {
          course: { userId },
        },
        select: {
          id: true,
          date: true,
          startTime: true,
          endTime: true,
          room: true,
          location: true,
          status: true,
          content: true,
          personalNote: true,
          courseId: true,
          course: {
            select: { id: true, name: true, courseCode: true, color: true },
          },
        },
        orderBy: { date: 'desc' },
      }),
      prisma.assignment.findMany({
        where: { userId },
        select: {
          id: true,
          title: true,
          description: true,
          dueDate: true,
          completed: true,
          priority: true,
          courseId: true,
          course: {
            select: { id: true, name: true, color: true },
          },
        },
        orderBy: { dueDate: 'asc' },
      }),
      prisma.exam.findMany({
        where: { userId },
        select: {
          id: true,
          title: true,
          type: true,
          date: true,
          startTime: true,
          endTime: true,
          room: true,
          location: true,
          courseId: true,
          course: {
            select: { id: true, name: true, color: true },
          },
        },
        orderBy: { date: 'asc' },
      }),
    ]);

    const matchedCourses: typeof courses = [];
    for (const c of courses) {
      if (matchedCourses.length >= MAX_HITS_PER_GROUP) break;
      if (
        c.name.toLowerCase().includes(q) ||
        c.courseCode.toLowerCase().includes(q) ||
        (c.instructor && c.instructor.toLowerCase().includes(q))
      ) {
        matchedCourses.push(c);
      }
    }

    const matchedSessions: Array<{
      id: string;
      date: Date;
      startTime: string;
      endTime: string;
      room: string | null;
      location: string | null;
      status: string;
      courseId: string;
      course: { id: string; name: string; courseCode: string; color: string };
    }> = [];
    const matchedNotes: typeof allSessions = [];

    for (const s of allSessions) {
      if (matchedSessions.length < MAX_HITS_PER_GROUP && s.status !== 'cancelled') {
        const isoDate = toVnDateString(s.date);
        const vnDate = formatIsoToVnDate(isoDate);
        if (
          s.course.name.toLowerCase().includes(q) ||
          s.course.courseCode.toLowerCase().includes(q) ||
          (s.room && s.room.toLowerCase().includes(q)) ||
          (s.location && s.location.toLowerCase().includes(q)) ||
          isoDate.includes(q) ||
          vnDate.includes(q)
        ) {
          matchedSessions.push({
            id: s.id,
            date: s.date,
            startTime: s.startTime,
            endTime: s.endTime,
            room: s.room,
            location: s.location,
            status: s.status,
            courseId: s.courseId,
            course: s.course,
          });
        }
      }

      const hasNote = Boolean(s.content?.trim() || s.personalNote?.trim());
      if (hasNote && matchedNotes.length < MAX_HITS_PER_GROUP) {
        const plainContent = s.content ? s.content.replace(HTML_TAG_RE, ' ').toLowerCase() : '';
        const plainNote = s.personalNote
          ? s.personalNote.replace(HTML_TAG_RE, ' ').toLowerCase()
          : '';
        if (
          s.course.name.toLowerCase().includes(q) ||
          plainContent.includes(q) ||
          plainNote.includes(q)
        ) {
          matchedNotes.push(s);
        }
      }

      if (
        matchedSessions.length >= MAX_HITS_PER_GROUP &&
        matchedNotes.length >= MAX_HITS_PER_GROUP
      ) {
        break;
      }
    }

    const matchedAssignments: typeof assignments = [];
    for (const a of assignments) {
      if (matchedAssignments.length >= MAX_HITS_PER_GROUP) break;
      if (
        a.title.toLowerCase().includes(q) ||
        (a.description && a.description.toLowerCase().includes(q)) ||
        a.course.name.toLowerCase().includes(q)
      ) {
        matchedAssignments.push(a);
      }
    }

    const matchedExams: typeof exams = [];
    for (const e of exams) {
      if (matchedExams.length >= MAX_HITS_PER_GROUP) break;
      if (
        e.title.toLowerCase().includes(q) ||
        (e.room && e.room.toLowerCase().includes(q)) ||
        e.course.name.toLowerCase().includes(q)
      ) {
        matchedExams.push(e);
      }
    }

    return NextResponse.json({
      courses: matchedCourses,
      sessions: matchedSessions,
      notes: matchedNotes,
      assignments: matchedAssignments,
      exams: matchedExams,
    });
  } catch (error) {
    return handleApiError(error, 'Lỗi tìm kiếm');
  }
}
