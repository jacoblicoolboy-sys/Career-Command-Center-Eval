export interface ResumeFile {
  id: string;
  name: string;
  path: string;
  year: string;
  kind: string;
  size: number;
  sha256: string;
  key: string;
  contentType: string;
  uploadedAt?: string;
  source?: "seed" | "upload";
}

export const RESUME_FOLDER = '仿真简历库';

export const RESUME_FILES: ResumeFile[] = [
  {
    "id": "resume-001",
    "name": "2022-03-15_产品运营_陈明远.docx",
    "path": "仿真简历库/2022-03-15_产品运营_陈明远.docx",
    "year": "2022",
    "kind": "docx",
    "size": 37325,
    "sha256": "51e318ca55efa7b27727eaff5ed65f3c0578dcd6074cd92e780212a22b4c58d2",
    "key": "eval/resume-library/001-2022-03-15_产品运营_陈明远.docx",
    "contentType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  },
  {
    "id": "resume-002",
    "name": "2023-02-13_海外内容运营_陈明远.pdf",
    "path": "仿真简历库/2023-02-13_海外内容运营_陈明远.pdf",
    "year": "2023",
    "kind": "pdf",
    "size": 42738,
    "sha256": "1795cd3d9e3be534982c4fa09d62f063c1b8f3be76b913cfe5a38eb33be56fd0",
    "key": "eval/resume-library/002-2023-02-13_海外内容运营_陈明远.pdf",
    "contentType": "application/pdf"
  },
  {
    "id": "resume-003",
    "name": "2023-12-22_产品经理_平台方向.pdf",
    "path": "仿真简历库/2023-12-22_产品经理_平台方向.pdf",
    "year": "2023",
    "kind": "pdf",
    "size": 39536,
    "sha256": "e5ed2e8168ac7665a999b11bc0552d018588bab4438e3109bcdb00b519bbfbd1",
    "key": "eval/resume-library/003-2023-12-22_产品经理_平台方向.pdf",
    "contentType": "application/pdf"
  },
  {
    "id": "resume-004",
    "name": "2024-04-15_产品经理_陈明远.pdf",
    "path": "仿真简历库/2024-04-15_产品经理_陈明远.pdf",
    "year": "2024",
    "kind": "pdf",
    "size": 39521,
    "sha256": "07ee6f4ef84a68bbe544bebeea92f678f1c75204456b5a2d0a5067ecaf2959eb",
    "key": "eval/resume-library/004-2024-04-15_产品经理_陈明远.pdf",
    "contentType": "application/pdf"
  },
  {
    "id": "resume-005",
    "name": "2025-06-05_通用版_陈明远.pdf",
    "path": "仿真简历库/2025-06-05_通用版_陈明远.pdf",
    "year": "2025",
    "kind": "pdf",
    "size": 39521,
    "sha256": "579599de63d97036e886cc089a83e4f862e1f65bfd933dea0a695cc5fca30bd7",
    "key": "eval/resume-library/005-2025-06-05_通用版_陈明远.pdf",
    "contentType": "application/pdf"
  },
  {
    "id": "resume-006",
    "name": "2025-06-16_产品运营_英文版.pdf",
    "path": "仿真简历库/2025-06-16_产品运营_英文版.pdf",
    "year": "2025",
    "kind": "pdf",
    "size": 39520,
    "sha256": "fa968a1b080049eee5e80f297cddfe1fab193ec265151bb7eef5f7b6965c9859",
    "key": "eval/resume-library/006-2025-06-16_产品运营_英文版.pdf",
    "contentType": "application/pdf"
  },
  {
    "id": "resume-007",
    "name": "2025-07-22_产品经理_陈明远_示例大学.pdf",
    "path": "仿真简历库/2025-07-22_产品经理_陈明远_示例大学.pdf",
    "year": "2025",
    "kind": "pdf",
    "size": 39540,
    "sha256": "e1c4401710d7b3c53b56321a9388278f57eb172bae96f9212d2a8cfbc73e3cc0",
    "key": "eval/resume-library/007-2025-07-22_产品经理_陈明远_示例大学.pdf",
    "contentType": "application/pdf"
  },
  {
    "id": "resume-008",
    "name": "2023-12-22_产品经理_银行方向_陈明远_评测仿真.pdf",
    "path": "仿真简历库/2023-12-22_产品经理_银行方向_陈明远_评测仿真.pdf",
    "year": "2023",
    "kind": "pdf",
    "size": 864988,
    "sha256": "ebd63945ee057826f95914ca52e5ffe81aef78c405d60e2cccef657f5fc185b2",
    "key": "eval/resume-library/008-2023-12-22_产品经理_银行方向_陈明远_评测仿真.pdf",
    "contentType": "application/pdf"
  }
];
