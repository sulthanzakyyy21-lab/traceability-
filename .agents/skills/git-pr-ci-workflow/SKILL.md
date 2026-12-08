---
name: git-pr-ci-workflow
description: Alur wajib Git, Pull Request, dan CI/CD setiap kali user meminta push ke GitHub, membuat fitur/perbaikan baru, atau membuat PR — cek update origin/main, isolasi branch feat/ atau fix/, verifikasi lokal, buat PR ke main, dan pastikan seluruh GitHub Actions CI hijau.
---

# Standar Alur Git, Pull Request & CI/CD

Setiap kali user meminta untuk **push ke git**, **membuat PR**, atau **mulai mengerjakan fitur/perbaikan baru**, ikuti urutan kerja wajib berikut agar tidak bentrok dengan pekerjaan mentor dan `main` selalu aman/hijau:

## 1. Cek Pembaruan & Isolasi Branch (`1 Fitur = 1 Branch Baru`)
1. Jalankan `git fetch origin` dan cek status terhadap `origin/main` (`git rev-list --left-right --count origin/main...HEAD`).
2. **Dilarang keras** ngoding atau push langsung ke `main`.
3. **Jangan menumpuk fitur baru di branch lama yang PR-nya sudah di-merge.** Sebelum mulai fitur/perbaikan baru:
   - Sinkronkan dari `origin/main` terbaru.
   - Buat branch baru dengan prefix `feat/<nama-fitur>` atau `fix/<nama-perbaikan>` agar workflow `.github/workflows/ci.yml` otomatis berjalan saat push.
4. Jika di branch kerja saat ini `origin/main` sudah maju (ada commit baru dari mentor/PR lain):
   - Tarik & gabungkan `origin/main` ke branch kerja (`git merge origin/main`), lalu sesuaikan kode, migrasi DB, atau test jika ada perubahan/konflik.

## 2. Verifikasi Lokal Sebelum Push
Sebelum `git push`, pastikan pemeriksaan berikut lulus di lokal:
- **Syntax & Modularitas (`<= 200 baris/file` di `server/`)**: `node -c` pada file yang diubah dan jalankan `node --test test/safety-fixes.test.js`.
- **Unit & Integration Tests**: jalankan test terkait (mis. `test/scanner.test.js`, `test/qcAutoDetect.test.js`, `test/division-review.test.js`, atau suite dengan `DB_NAME=db_traceability_sja_test` jika DB uji terisolasi tersedia).
- **Frontend & Security**: `npm --prefix client run lint`, `npm run client:build`, dan `node scripts/security-scan.js`.
- **Sinkronisasi Migrasi DB**: Jika menambah/mengubah kolom tabel (seperti di `server/config/fgwColumns.js` atau `server/tableConfig.js`), wajib perbarui juga file migrasi di `server/db/migrations/` (untuk mode `fresh` via `CREATE TABLE` maupun `upgraded` via `ALTER TABLE`) serta test CSV/Excel terkait.

## 3. Push, Pull Request & Gate CI/CD Hijau
1. Push branch ke remote: `git push -u origin <nama-branch>`.
2. Cek apakah sudah ada Pull Request terbuka ke `main` untuk branch tersebut; jika belum, buatkan PR ke `main` (via `gh` atau GitHub REST API menggunakan credential git lokal tanpa pernah mencetak token).
3. Pantau seluruh job GitHub Actions (`Backend Test, Coverage & Schema (fresh)`, `Backend Test, Coverage & Schema (upgraded)`, `Frontend Build & Bundle Verification`, `Dependency Security & Secret Scan`, `PD-01`, `SJA-PRAS v1.0`) hingga **semua berstatus `completed` dengan `conclusion: success`** dan status PR `mergeable: true` (`mergeable_state: 'clean'`).
4. Jika ada job CI yang gagal:
   - Ambil log error dari job yang gagal, perbaiki akar masalahnya di branch kerja, verifikasi lokal, lalu commit & push ulang sampai seluruh gate CI hijau.
   - **Dilarang** force-push ke `main` atau menyarankan merge sebelum semua gate CI hijau.
