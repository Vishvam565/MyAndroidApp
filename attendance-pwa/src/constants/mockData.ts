import type { WeeklyTrendPoint } from '@/components';
import type { AttendanceStatus, DayOfWeek } from '@/types';

export type ClassCategory = 'theory' | 'practical';

export interface MockSubject {
  id: string;
  code: string;
  name: string;
  shortName: string;
  instructor: string;
  credits: number;
  targetPercentage: number;
  accentColor: string;
  theoryAttended: number;
  theoryConducted: number;
  practicalAttended: number;
  practicalConducted: number;
}

export interface MockTimetableSlot {
  id: string;
  subjectId: string;
  dayOfWeek: DayOfWeek;
  startTime: string;
  endTime: string;
  room: string;
  category: ClassCategory;
  statusToday?: 'completed' | 'live' | 'upcoming';
  initialAttendance?: AttendanceStatus;
}

export interface MockSubjectSessionLog {
  id: string;
  subjectId: string;
  dateLabel: string;
  timeRange: string;
  category: ClassCategory;
  topic: string;
  status: AttendanceStatus;
}

export const MOCK_STUDENT = {
  fullName: 'Aarav Mehta',
  initials: 'AM',
  rollNumber: '23CS1048',
  email: 'aarav.mehta@campus.edu',
  institution: 'National Institute of Technology',
  program: 'B.Tech Computer Science',
  semesterName: 'Semester 5 • Fall 2026',
  semesterRange: 'Aug 10 – Dec 18, 2026',
  defaultTarget: 75,
} as const;

export const MOCK_SUBJECTS: readonly MockSubject[] = [
  {
    id: 'sub-os',
    code: 'CS301',
    name: 'Operating Systems',
    shortName: 'OS',
    instructor: 'Dr. Kavita Rao',
    credits: 4,
    targetPercentage: 75,
    accentColor: '#4f46e5',
    theoryAttended: 24,
    theoryConducted: 28,
    practicalAttended: 10,
    practicalConducted: 11,
  },
  {
    id: 'sub-dbms',
    code: 'CS302',
    name: 'Database Management Systems',
    shortName: 'DBMS',
    instructor: 'Prof. Rohan Nair',
    credits: 4,
    targetPercentage: 75,
    accentColor: '#2563eb',
    theoryAttended: 22,
    theoryConducted: 26,
    practicalAttended: 11,
    practicalConducted: 12,
  },
  {
    id: 'sub-cn',
    code: 'CS303',
    name: 'Computer Networks',
    shortName: 'CN',
    instructor: 'Dr. Siddharth Sen',
    credits: 3,
    targetPercentage: 75,
    accentColor: '#d97706',
    theoryAttended: 16,
    theoryConducted: 23,
    practicalAttended: 7,
    practicalConducted: 10,
  },
  {
    id: 'sub-ai',
    code: 'CS304',
    name: 'Artificial Intelligence',
    shortName: 'AI',
    instructor: 'Dr. Meera Iyer',
    credits: 4,
    targetPercentage: 75,
    accentColor: '#059669',
    theoryAttended: 25,
    theoryConducted: 27,
    practicalAttended: 9,
    practicalConducted: 10,
  },
  {
    id: 'sub-se',
    code: 'CS305',
    name: 'Software Engineering',
    shortName: 'SE',
    instructor: 'Prof. Arjun Verma',
    credits: 3,
    targetPercentage: 75,
    accentColor: '#dc2626',
    theoryAttended: 13,
    theoryConducted: 20,
    practicalAttended: 5,
    practicalConducted: 8,
  },
] as const;

export const MOCK_TIMETABLE_SLOTS: readonly MockTimetableSlot[] = [
  // Monday (1)
  {
    id: 'slot-mon-1',
    subjectId: 'sub-os',
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '10:00',
    room: 'LH-204',
    category: 'theory',
    statusToday: 'completed',
    initialAttendance: 'PRESENT',
  },
  {
    id: 'slot-mon-2',
    subjectId: 'sub-dbms',
    dayOfWeek: 1,
    startTime: '10:15',
    endTime: '11:15',
    room: 'LH-204',
    category: 'theory',
    statusToday: 'live',
  },
  {
    id: 'slot-mon-3',
    subjectId: 'sub-cn',
    dayOfWeek: 1,
    startTime: '11:30',
    endTime: '12:30',
    room: 'LH-108',
    category: 'theory',
    statusToday: 'upcoming',
  },
  {
    id: 'slot-mon-4',
    subjectId: 'sub-os',
    dayOfWeek: 1,
    startTime: '14:00',
    endTime: '16:00',
    room: 'Systems Lab 2',
    category: 'practical',
    statusToday: 'upcoming',
  },
  // Tuesday (2)
  {
    id: 'slot-tue-1',
    subjectId: 'sub-ai',
    dayOfWeek: 2,
    startTime: '09:00',
    endTime: '10:00',
    room: 'LH-301',
    category: 'theory',
  },
  {
    id: 'slot-tue-2',
    subjectId: 'sub-se',
    dayOfWeek: 2,
    startTime: '10:15',
    endTime: '11:15',
    room: 'LH-102',
    category: 'theory',
  },
  {
    id: 'slot-tue-3',
    subjectId: 'sub-dbms',
    dayOfWeek: 2,
    startTime: '13:30',
    endTime: '15:30',
    room: 'DB Lab 1',
    category: 'practical',
  },
  // Wednesday (3)
  {
    id: 'slot-wed-1',
    subjectId: 'sub-cn',
    dayOfWeek: 3,
    startTime: '09:00',
    endTime: '10:00',
    room: 'LH-108',
    category: 'theory',
  },
  {
    id: 'slot-wed-2',
    subjectId: 'sub-os',
    dayOfWeek: 3,
    startTime: '10:15',
    endTime: '11:15',
    room: 'LH-204',
    category: 'theory',
  },
  {
    id: 'slot-wed-3',
    subjectId: 'sub-ai',
    dayOfWeek: 3,
    startTime: '14:00',
    endTime: '16:00',
    room: 'AI Studio',
    category: 'practical',
  },
  // Thursday (4)
  {
    id: 'slot-thu-1',
    subjectId: 'sub-dbms',
    dayOfWeek: 4,
    startTime: '09:00',
    endTime: '10:00',
    room: 'LH-204',
    category: 'theory',
  },
  {
    id: 'slot-thu-2',
    subjectId: 'sub-se',
    dayOfWeek: 4,
    startTime: '11:30',
    endTime: '12:30',
    room: 'LH-102',
    category: 'theory',
  },
  {
    id: 'slot-thu-3',
    subjectId: 'sub-cn',
    dayOfWeek: 4,
    startTime: '14:00',
    endTime: '16:00',
    room: 'Net Lab 3',
    category: 'practical',
  },
  // Friday (5)
  {
    id: 'slot-fri-1',
    subjectId: 'sub-ai',
    dayOfWeek: 5,
    startTime: '09:00',
    endTime: '10:00',
    room: 'LH-301',
    category: 'theory',
  },
  {
    id: 'slot-fri-2',
    subjectId: 'sub-os',
    dayOfWeek: 5,
    startTime: '10:15',
    endTime: '11:15',
    room: 'LH-204',
    category: 'theory',
  },
  {
    id: 'slot-fri-3',
    subjectId: 'sub-se',
    dayOfWeek: 5,
    startTime: '13:30',
    endTime: '15:30',
    room: 'SE Lab 1',
    category: 'practical',
  },
  // Saturday (6)
  {
    id: 'slot-sat-1',
    subjectId: 'sub-cn',
    dayOfWeek: 6,
    startTime: '10:00',
    endTime: '11:00',
    room: 'LH-108',
    category: 'theory',
  },
] as const;

export const MOCK_WEEKLY_TREND: readonly WeeklyTrendPoint[] = [
  { label: 'W1', percentage: 92, attended: 12, total: 13 },
  { label: 'W2', percentage: 86, attended: 13, total: 15 },
  { label: 'W3', percentage: 73, attended: 11, total: 15 },
  { label: 'W4', percentage: 68, attended: 10, total: 15 },
  { label: 'W5', percentage: 80, attended: 12, total: 15 },
  { label: 'W6', percentage: 85, attended: 11, total: 13 },
] as const;

export const MOCK_SUBJECT_LOGS: readonly MockSubjectSessionLog[] = [
  {
    id: 'log-1',
    subjectId: 'sub-os',
    dateLabel: 'Mon, Dec 6',
    timeRange: '09:00 – 10:00',
    category: 'theory',
    topic: 'Deadlock Avoidance & Banker’s Algorithm',
    status: 'PRESENT',
  },
  {
    id: 'log-2',
    subjectId: 'sub-os',
    dateLabel: 'Fri, Dec 3',
    timeRange: '10:15 – 11:15',
    category: 'theory',
    topic: 'Virtual Memory & Page Replacement',
    status: 'PRESENT',
  },
  {
    id: 'log-3',
    subjectId: 'sub-os',
    dateLabel: 'Wed, Dec 1',
    timeRange: '10:15 – 11:15',
    category: 'theory',
    topic: 'Semaphore Synchronization Patterns',
    status: 'ABSENT',
  },
  {
    id: 'log-4',
    subjectId: 'sub-os',
    dateLabel: 'Mon, Nov 29',
    timeRange: '14:00 – 16:00',
    category: 'practical',
    topic: 'POSIX Threads & Mutex Lab',
    status: 'PRESENT',
  },
  {
    id: 'log-5',
    subjectId: 'sub-cn',
    dateLabel: 'Thu, Dec 4',
    timeRange: '14:00 – 16:00',
    category: 'practical',
    topic: 'Wireshark TCP Congestion Capture',
    status: 'ABSENT',
  },
  {
    id: 'log-6',
    subjectId: 'sub-cn',
    dateLabel: 'Wed, Dec 1',
    timeRange: '09:00 – 10:00',
    category: 'theory',
    topic: 'OSPF & BGP Routing Protocols',
    status: 'PRESENT',
  },
  {
    id: 'log-7',
    subjectId: 'sub-se',
    dateLabel: 'Fri, Dec 3',
    timeRange: '13:30 – 15:30',
    category: 'practical',
    topic: 'Sprint Retrospective & UML Sequence Diagrams',
    status: 'ABSENT',
  },
  {
    id: 'log-8',
    subjectId: 'sub-dbms',
    dateLabel: 'Thu, Dec 4',
    timeRange: '09:00 – 10:00',
    category: 'theory',
    topic: 'B+ Tree Indexing & Query Plans',
    status: 'PRESENT',
  },
  {
    id: 'log-9',
    subjectId: 'sub-ai',
    dateLabel: 'Fri, Dec 3',
    timeRange: '09:00 – 10:00',
    category: 'theory',
    topic: 'Markov Decision Processes',
    status: 'PRESENT',
  },
] as const;

export function getSubjectById(subjectId: string): MockSubject | undefined {
  return MOCK_SUBJECTS.find((subject) => subject.id === subjectId);
}

export function getTodaySampleSlots(): readonly MockTimetableSlot[] {
  return MOCK_TIMETABLE_SLOTS.filter((slot) => slot.dayOfWeek === 1);
}
