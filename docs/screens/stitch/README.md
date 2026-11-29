# Stitch Reference Screens & Aligno Design System

**Project:** Aligno SaaS Dashboard System (`9176305271440795437`)  
**Status:** Structural layout reference only — color tokens & final navigation follow [DESIGN-SYSTEM.md](../../../DESIGN-SYSTEM.md) (**Golden Yellow Edition**, `#F59E0B`) and [docs/build-spec.md](../../build-spec.md) V1.  
**Downloaded:** 2026-11-28

---

## 1. Inventory 9 Screen Reference

| # | Screen Title | Stitch Screen ID | Size (px) | Local Files |
| :--- | :--- | :--- | :--- | :--- |
| 1 | CMS Content Management | `62104e922fcf4609a6a74bf706425f91` | `2560×3742` | [01-cms-content-management.png](./01-cms-content-management.png), [html](./01-cms-content-management.html) |
| 2 | Berita | `90aa39b0da374b51b18efe05f4c35ee8` | `2560×2048` | [02-berita.png](./02-berita.png), [html](./02-berita.html) |
| 3 | Program Kerja | `65eb1251451a4caeba53df3e0a148e20` | `2560×2702` | [03-program-kerja.png](./03-program-kerja.png), [html](./03-program-kerja.html) |
| 4 | Kas Asisten | `82680aad11c64d0a8b28e92fccfbcad9` | `2560×2048` | [04-kas-asisten.png](./04-kas-asisten.png), [html](./04-kas-asisten.html) |
| 5 | Calendar | `ac6b9ad504584eee994a695ac421f397` | `2560×2048` | [05-calendar.png](./05-calendar.png), [html](./05-calendar.html) |
| 6 | Data Asisten | `9282aeca1b1a426c940ebce0af6c9da5` | `2560×2048` | [06-data-asisten.png](./06-data-asisten.png), [html](./06-data-asisten.html) |
| 7 | Dashboard | `654c3cd8db4c49b4a0418baff18a5753` | `2560×2256` | [07-dashboard.png](./07-dashboard.png), [html](./07-dashboard.html) |
| 8 | Split-Card Login Page | `1edc4f797ac14e7eadad0ab6f5293bb1` | `2560×2136` | [08-split-card-login.png](./08-split-card-login.png), [html](./08-split-card-login.html) |
| 9 | SaaS Portal | `83d4a61b2f484a6eac43336f1aeaa0bd` | `2560×2144` | [09-saas-portal.png](./09-saas-portal.png), [html](./09-saas-portal.html) |

---

## 2. Design System Tokens (Aligno / Mobile Comm Lab)

- **Typography:** `Inter` (`headline-lg` `22px` bold, `headline-md` `18px` semibold, `title-card` `14px` semibold, `body-default` `13px` regular, `body-meta` `12px`, `label-pill` `11px` medium)
- **Surfaces & Borders:**
  - Canvas Primary: `#FFFFFF` (Material surface: `#F8F9FF`)
  - Sidebar / Chrome: `#F7F8FA` (right border `1px solid #E8EAED`, width `240px` desktop / `64px` tablet)
  - Secondary Surface / Wells: `#F4F5F7`
  - Hairline Border: `#E8EAED`, Card Border: `#EBECEF`
- **Text:** Primary `#111827`, Secondary `#4B5563`, Muted `#8C93A0`
- **Brand Accent:** Primary `#5850EC` (Hover `#4F46E5`, Active `#4338CA`)
- **Semantic Status Pills:**
  - To-do: `#E5E7EB` / `#6B7280`
  - Completed: `#DCFCE7` / `#15803D`
  - In Progress: `#DBEAFE` / `#1D4ED8`
  - In Review: `#FEF3C7` / `#B45309`
  - Planning: `#F3E8FF` / `#6D28D9`
- **Controls & Geometry:** Button & Input height `32px`, Control radius `6px`–`8px`, Card radius `10px`, Pill radius `9999px`.

---

## 3. Sidebar Navigation Observed in Stitch (Draft Reference)

- **OVERVIEW:** `Dashboard`
- **MANAJEMEN LAB:**
  - `Master` (expandable): `Asisten`, `Mata Praktikum` *(catatan: Praktikum out-of-scope V1 di `product-overview.md`)*
  - `Calendar`
  - `Keuangan` (expandable): `Kas Asisten`, `Anggaran Pengadaan`
  - `Proker`
  - `Berita`
  - `CMS`
- **SISTEM:** `Settings`, `Dokumentasi`
