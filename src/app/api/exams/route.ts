import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';
import { parseVnDate } from '@/lib/timezone';
import { examSchema } from '@/lib/validations';

const batchExamSchema = z.object({
  exams: z
    .array(examSchema)
    .min(1, 'Cần ít nhất 1 lịch thi để lưu')
    .max(80, 'Chỉ hỗ trợ lưu tối đa 80 lịch thi mỗi lần'),
});

export async function GET(req: NextRequest) {
  try {
    const userId = await requireAuth();
    const { searchParams } = new URL(req.url);
    const courseId = searchParams.get('courseId');
    const type = searchParams.get('type');
    const semesterId = searchParams.get('semesterId');

    const exams = await prisma.exam.findMany({
      where: {
        userId,
        ...(courseId && courseId !== 'all' ? { courseId } : {}),
        ...(type && type !== 'all' ? { type } : {}),
        ...(semesterId && semesterId !== 'all' ? { course: { semesterId } } : {}),
      },
      include: {
        course: {
          select: { id: true, name: true, courseCode: true, color: true, semesterId: true },
        },
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });

    return NextResponse.json(exams);
  } catch (error) {
    return handleApiError(error, 'Không thể tải danh sách lịch thi');
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await requireAuth();
    const body = await req.json();

    // Atomic batch creation for OCR / multi-row exam import
    if (body && typeof body === 'object' && Array.isArray((body as { exams?: unknown }).exams)) {
      const { exams: parsedExams } = batchExamSchema.parse(body);
      const uniqueCourseIds = Array.from(new Set(parsedExams.map((item) => item.courseId)));

      const ownedCourses = await prisma.course.findMany({
        where: { id: { in: uniqueCourseIds }, userId },
        select: { id: true },
      });
      const ownedSet = new Set(ownedCourses.map((c) => c.id));
      const missingCourseIndex = parsedExams.findIndex((item) => !ownedSet.has(item.courseId));
      if (missingCourseIndex >= 0) {
        return NextResponse.json(
          { error: `Lịch thi #${missingCourseIndex + 1}: Môn học không tồn tại hoặc không thuộc tài khoản của bạn.` },
          { status: 404 }
        );
      }

      const createdExams = await prisma.$transaction(async (tx) => {
        const results = [];
        for (const item of parsedExams) {
          const created = await tx.exam.create({
            data: {
              title: item.title.trim(),
              type: item.type,
              date: parseVnDate(item.date),
              startTime: item.startTime?.trim() || null,
              endTime: item.endTime?.trim() || null,
              room: item.room?.trim() || null,
              location: item.location?.trim() || null,
              notes: item.notes?.trim() || null,
              courseId: item.courseId,
              userId,
            },
            include: {
              course: {
                select: { id: true, name: true, courseCode: true, color: true },
              },
            },
          });
          results.push(created);
        }
        return results;
      });

      return NextResponse.json(
        { success: true, count: createdExams.length, exams: createdExams },
        { status: 201 }
      );
    }

    const parsed = examSchema.parse(body);

    const course = await prisma.course.findFirst({
      where: { id: parsed.courseId, userId },
    });
    if (!course) {
      return NextResponse.json({ error: 'Môn học không tồn tại' }, { status: 404 });
    }

    const exam = await prisma.exam.create({
      data: {
        title: parsed.title.trim(),
        type: parsed.type,
        date: parseVnDate(parsed.date),
        startTime: parsed.startTime?.trim() || null,
        endTime: parsed.endTime?.trim() || null,
        room: parsed.room?.trim() || null,
        location: parsed.location?.trim() || null,
        notes: parsed.notes?.trim() || null,
        courseId: parsed.courseId,
        userId,
      },
      include: {
        course: {
          select: { id: true, name: true, courseCode: true, color: true },
        },
      },
    });

    return NextResponse.json(exam, { status: 201 });
  } catch (error) {
    return handleApiError(error, 'Không thể tạo lịch thi');
  }
}

