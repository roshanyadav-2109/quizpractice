import type { Source } from './exam-facts'

/**
 * What the OPPE is and how it counts in each course, for the OPPE pages (/oppe and /pyq/<course>/oppe-1|2). Every
 * statement is taken from IIT Madras's own documents, checked in October 2026: the BS Data Science grading document for
 * the September 2026 term (the weightage, eligibility and dates), the OPPE System Compatibility Test rules (the
 * proctoring) and the academic guidelines (malpractice). They are live documents, revised from term to term, so each
 * fact names its term and the pages link the documents. What is observed on past papers rather than published is
 * labelled so. Electronic Systems is named only for which of its courses have an OPPE: no grading document for its
 * September 2026 term was found.
 */

export const OPPE_CHECKED = 'October 2026'
export const OPPE_TERM = 'September 2026'

export const DS_GRADING: Source = {
  label: 'IITM BS Data Science grading document, September 2026 term',
  url: 'https://docs.google.com/document/d/e/2PACX-1vT_FeqnTq0Br4sUaN7OYAmj1B9MwjchyTEed1Bh5FkZvi5NyIMeAvvkuttostVsJBPjZcs3SjjEfiho/pub',
}
export const SCT_RULES: Source = {
  label: 'OPPE System Compatibility Test rules',
  url: 'https://docs.google.com/document/d/e/2PACX-1vS4Hhh4MsKD2WL8_D26Vw2WJKw0CBtPihZyKrnEM_kefRXm_O75GqTcJA6lR0X_xCiVL5gUi5y6_bjw/pub',
}
export const EXAM_LINKS: Source = { label: 'IITM BS Data Science — Exams', url: 'https://study.iitm.ac.in/ds/exam.html' }

/** Unknown IITians' free OPPE series on YouTube (the Programming in Python OPPE playlist). */
export const OPPE_SERIES = 'https://www.youtube.com/playlist?list=PLK6azu2-_UdycS9DiuNzXbQ8k8fRuuVVf'

/** The answers the OPPE pages give, each a sentence or two. */
export const OPPE_RULES = {
  what:
    'The Online Proctored Programming Exam: the exam of the IIT Madras BS programming courses where you write and run code instead of choosing options, taken online from home under proctoring.',
  courses:
    'In the Data Science degree, in the September 2026 term: Programming in Python, PDSA, DBMS, Java, System Commands, Machine Learning Practice, Programming in C, Introduction to Big Data and MLOps. In Electronic Systems: C programming and Linux at Foundation, Python at Diploma, and DBMS, PDSA, Java and MLP at Degree.',
  where:
    'Online, from home: IIT Madras conducts the OPPE in remote proctored online mode unless it says otherwise for a term. You need a laptop that has passed the System Compatibility Test, the latest Chrome, and a phone with a front camera on a stand for the Google Meet proctoring.',
  when:
    'IIT Madras sets the OPPE dates in each term’s grading document. In the September 2026 term, OPPE 1 is on Sunday 22 November 2026, a week after Quiz 1, and OPPE 2 on Sunday 20 December 2026 and Sunday 3 January 2027, between Quiz 2 and the end term on 10 January 2027. Slot timings are given closer to the date, and the timetable is subject to change.',
  marking:
    'Each course scores its OPPE out of 100 and counts it in the final score by its own formula, set out course by course on this page. IIT Madras does not publish how answers are checked; on past papers each question’s code is run against test cases, some shown and some hidden, and that is how Quiz Space checks your code too.',
  prepare:
    'Clear the System Compatibility Test early, on the laptop you will use: without it no OPPE is scheduled, and the exam must be taken on that same laptop.',
}

/** The OPPE's format, one fact a line. */
export const OPPE_FORMAT = [
  'Remote and proctored: taken online from home, unless IIT Madras says otherwise for a term.',
  'Generally 1.5 or 2 hours; the time varies from course to course.',
  'A System Compatibility Test (SCT) comes first: without it, no OPPE is scheduled.',
  'Proctored over Google Meet from a phone on a stand, showing the desk, the laptop, your face and both hands; no one else in the room.',
  'Help from AI tools such as LLMs counts as malpractice.',
  'Each course sets who may sit it, usually a minimum score in the weekly programming assignments.',
  'Past papers come in sections, and each question’s code is run against test cases (observed on past papers, not an official rule).',
]

export interface OppeCourse {
  /** The course's slug on Quiz Space; null for a course that has no page here. */
  slug: string | null
  name: string
  /** The course's OPPEs this term: "OPPE 1 and OPPE 2". */
  exams: string
  /** The OPPE's share of the final score in a phrase, then the published formula. */
  grading: string
  /** A paragraph: the weightage, what a grade needs, what it covers, who may sit it. */
  detail: string
}

/**
 * The Data Science courses with an OPPE in the September 2026 term, in the grading document's order. PE1, PE2, OPPE1
 * and OPPE2 are the OPPE scores, Qz1 and Qz2 the quizzes, F the end term, GAA the graded assignments; the formulas are
 * as published, spaced for reading.
 */
export const OPPE_COURSES: OppeCourse[] = [
  {
    slug: 'python',
    name: 'Programming in Python',
    exams: 'OPPE 1 and OPPE 2',
    grading: 'The better OPPE 25%, the other 20%: T = 0.15 Qz1 + 0.4 F + 0.25 max(PE1, PE2) + 0.2 min(PE1, PE2)',
    detail:
      'In Programming in Python the better of the two OPPEs counts for 25% of the final score and the other for 20%: T = 0.15 Qz1 + 0.4 F + 0.25 max(PE1, PE2) + 0.2 min(PE1, PE2). To get a grade you must attend the end term and score at least 40/100 in one OPPE. OPPE 1 covers weeks 1–5 and OPPE 2 weeks 1–8. To sit OPPE 1 you need the System Compatibility Test and at least 40/100 in each of the week 1–4 programming assignments; OPPE 2 also needs weeks 5–8 at 40 or more, and the best 5 of the first 7 weekly scores at 40 or more.',
  },
  {
    slug: 'pdsa',
    name: 'Programming, Data Structures and Algorithms using Python',
    exams: 'One OPPE, 120 minutes',
    grading: '20%: T = 0.05 GAA + 0.2 OP + 0.45 F + max(0.2 max(Qz1, Qz2), 0.10 Qz1 + 0.20 Qz2)',
    detail:
      'In PDSA the one OPPE, 120 minutes long, counts for 20% of the final score: T = 0.05 GAA + 0.2 OP + 0.45 F + max(0.2 max(Qz1, Qz2), 0.10 Qz1 + 0.20 Qz2). It has no pass mark of its own, and there is no repeat for those who miss it, since it affects only the course score. To sit it you need the System Compatibility Test and at least 40/100 in each of the week 2–8 programming assignments.',
  },
  {
    slug: 'dbms',
    name: 'Database Management Systems',
    exams: 'One OPPE, with a second attempt for those who fail',
    grading: '20%: T = 0.03 GAA2 + 0.02 GAA3 + 0.2 OPPE + 0.45 F + max(0.2 max(Qz1, Qz2), 0.10 Qz1 + 0.20 Qz2)',
    detail:
      'In DBMS the OPPE counts for 20% of the final score: T = 0.03 GAA2 + 0.02 GAA3 + 0.2 OPPE + 0.45 F + max(0.2 max(Qz1, Qz2), 0.10 Qz1 + 0.20 Qz2). To get a grade you need at least 35% in it and its Python–database connectivity question right. It covers SQL (weeks 2–3) and connecting Python to a database (week 7). It is sat on the first OPPE date; only those who fail get a second attempt, and those absent the first time get none.',
  },
  {
    slug: 'java',
    name: 'Programming Concepts using Java',
    exams: 'OPPE 1 and OPPE 2',
    grading:
      'The better OPPE 20%, the other a 10% bonus: T = 0.05 GAA + 0.2 max(PE1, PE2) + 0.45 F + max(0.2 max(Qz1, Qz2), 0.10 Qz1 + 0.20 Qz2) + bonus 0.10 min(PE1, PE2)',
    detail:
      'In Java the better of the two OPPEs counts for 20% of the final score and the other as a 10% bonus: T = 0.05 GAA + 0.2 max(PE1, PE2) + 0.45 F + max(0.2 max(Qz1, Qz2), 0.10 Qz1 + 0.20 Qz2) + bonus 0.10 min(PE1, PE2). To get a grade you need at least 30% in one OPPE. OPPE 1 covers weeks 2–6 and OPPE 2 weeks 2–9. To sit OPPE 1 you need the System Compatibility Test and at least 40/100 in each of the week 2–4 programming assignments; OPPE 2 needs weeks 5–8 at 40 or more and eligibility for the end term.',
  },
  {
    slug: 'system-commands',
    name: 'System Commands',
    exams: 'One OPPE, and a ReOPPE',
    grading: '30%: T = 0.05 GAA + 0.25 Qz1 + 0.3 OPPE + 0.3 F + 0.1 BPTA',
    detail:
      'In System Commands the OPPE counts for 30% of the final score: T = 0.05 GAA + 0.25 Qz1 + 0.3 OPPE + 0.3 F + 0.1 BPTA, where BPTA is the biweekly programming tests. To get a grade you need at least 40/100 in it. It covers weeks 1–9. To sit it, the average of the first three biweekly programming tests must be at least 40/100. A ReOPPE is open to those who score at least 20 marks in the OPPE and stay at least 1 hour 30 minutes in the proctoring Meet.',
  },
  {
    slug: 'mlp',
    name: 'Machine Learning Practice',
    exams: 'OPPE 1 and OPPE 2',
    grading: '20% each: T = 0.05 GAA + 0.40 F + 0.20 OPPE1 + 0.20 OPPE2 + 0.15 KA',
    detail:
      'In Machine Learning Practice each OPPE counts for 20% of the final score: T = 0.05 GAA + 0.40 F + 0.20 OPPE1 + 0.20 OPPE2 + 0.15 KA, where KA is the Kaggle assignments. To get a grade you need at least 40/100 in one OPPE.',
  },
  {
    slug: 'programming-in-c',
    name: 'Programming in C',
    exams: 'OPPE 1 and OPPE 2',
    grading: '20% each: T = 0.10 GAA + 0.20 Qz1 + 0.20 OPPE1 + 0.20 OPPE2 + 0.30 F',
    detail:
      'In Programming in C each OPPE counts for 20% of the final score: T = 0.10 GAA + 0.20 Qz1 + 0.20 OPPE1 + 0.20 OPPE2 + 0.30 F. To get a grade you need at least 40/100 in one OPPE.',
  },
  {
    slug: 'intro-big-data',
    name: 'Introduction to Big Data',
    exams: 'OPPE 1 and OPPE 2',
    grading: 'OPPE 1 20%, OPPE 2 40%: T = 0.1 GAA + 0.3 F + 0.2 OPPE1 + 0.4 OPPE2 + bonus',
    detail:
      'In Introduction to Big Data OPPE 1 counts for 20% of the final score and OPPE 2 for 40%: T = 0.1 GAA + 0.3 F + 0.2 OPPE1 + 0.4 OPPE2 + bonus.',
  },
  {
    slug: null,
    name: 'MLOps',
    exams: 'OPPE 1 and OPPE 2',
    grading: '25% each: T = 0.2 GAA + 0.3 F + 0.25 OPPE1 + 0.25 OPPE2 + bonus, capped at 100',
    detail:
      'In MLOps each OPPE counts for 25% of the final score: T = 0.2 GAA + 0.3 F + 0.25 OPPE1 + 0.25 OPPE2 + bonus, capped at 100.',
  },
]

/** How the OPPE counts in one course, by its slug here; null for a course without one. */
export function oppeCourse(slug: string): OppeCourse | null {
  return OPPE_COURSES.find((course) => course.slug === slug) ?? null
}
