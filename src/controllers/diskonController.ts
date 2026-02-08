import { Request, Response } from "express";
import { JenisMenu, PrismaClient } from "@prisma/client";
import dayjs from "dayjs";
import fs from "fs";
import dotenv from "dotenv"
dotenv.config()
import { BASE_URL } from "../global";
import { error } from "console";

const prisma = new PrismaClient({ errorFormat: "pretty" });

// ============================================================
// 1. DETAIL DISKON: Melihat rincian satu diskon & menu terkait
// ============================================================
export const detailDiskon = async (req: Request, res: Response) => {
  try {
    const { id } = req.params; // Ambil ID diskon dari URL

    const data = await prisma.diskon.findFirst({
      where: { id: Number(id) },
      include: {
        stan: true, // Sertakan data stan pemilik diskon
        menu_diskon: {
          include: {
            menu: true, // Sertakan daftar menu yang memakai diskon ini
          },
        },
      },
    });

    if (!data) {
      return res.status(404).json({ status: false, message: "Diskon tidak ditemukan" });
    }

    return res.status(200).json({
      status: true,
      message: "Detail diskon ditemukan",
      data,
    });
  } catch (err) {
    return res.status(400).json({ status: false, message: `${err}` });
  }
};

// ============================================================
// 2. TAMBAH DISKON: Membuat promo baru (Identitas Promo)
// ============================================================
export const tambahDiskon = async (req: Request, res: Response) => {
  try {
    const { nama_diskon, persentase_diskon, tanggal_awal, tanggal_akhir } = req.body;
    const user = (req as any).users; // Ambil data user dari token (Middleware)

    // Validasi admin stan
    if (user.role !== "admin_stan") {
      return res.status(403).json({
        status: false,
        message: "Anda bukan admin stan",
      });
    }

    // Ambil stan milik user
    const stan = await prisma.stan.findFirst({
      where: { id_user: user.id },
    });

    if (!stan) {
      return res.status(404).json({
        status: false,
        message: "Stan tidak ditemukan",
      });
    }

    // Simpan data diskon baru ke database
    const newDiskon = await prisma.diskon.create({
      data: {
        nama_diskon,
        persentase_diskon: Number(persentase_diskon),
        tanggal_awal: new Date(tanggal_awal),
        tanggal_akhir: new Date(tanggal_akhir),
        id_stan: stan.id, // Hubungkan diskon ke stan si admin
      },
    });

    return res.status(200).json({
      status: true,
      message: "Diskon berhasil dibuat",
      data: newDiskon,
    });

  } catch (err) {
    return res.status(400).json({
      status: false,
      message: `${err}`,
    });
  }
};

// ============================================================
// 3. UPDATE DISKON: Mengubah data promo yang sudah ada
// ============================================================
export const updateDiskon = async (req: Request, res: Response) => {
  try {
    const { id_diskon } = req.params; // ⬅ ID sekarang dari params
    const { nama_diskon, persentase_diskon, tanggal_awal, tanggal_akhir } = req.body;
    const user = (req as any).users;

    if (user.role !== "admin_stan") {
      return res.status(403).json({ status: false, message: "Anda bukan admin stan" });
    }

    // Pastikan id_diskon valid
    if (!id_diskon || isNaN(Number(id_diskon))) {
      return res.status(400).json({
        status: false,
        message: "ID diskon tidak valid",
      });
    }

    // Cek apakah diskon ada
    const diskon = await prisma.diskon.findFirst({
      where: { id: Number(id_diskon) },
    });

    if (!diskon) {
      return res.status(404).json({ status: false, message: "Diskon tidak ditemukan" });
    }

    // Update data. Jika input kosong, gunakan data lama (Nullish Coalescing ??)
    const updated = await prisma.diskon.update({
      where: { id: Number(id_diskon) },
      data: {
        nama_diskon: nama_diskon ?? diskon.nama_diskon,
        persentase_diskon: persentase_diskon ? Number(persentase_diskon) : diskon.persentase_diskon,
        tanggal_awal: tanggal_awal ? new Date(tanggal_awal) : diskon.tanggal_awal,
        tanggal_akhir: tanggal_akhir ? new Date(tanggal_akhir) : diskon.tanggal_akhir,
      },
    });

    return res.status(200).json({
      status: true,
      message: "Diskon berhasil diperbarui",
      data: updated,
    });
  } catch (err) {
    return res.status(400).json({
      status: false,
      message: `Terjadi sebuah kesalahan: ${err}`,
    });
  }
};

// ============================================================
// 4. GET DISKON (ADMIN): Melihat daftar diskon milik stannya
// ============================================================

export const getDiskon = async (req: Request, res: Response) => {
  try {
    const user = (req as any).users;

    if (user.role !== "admin_stan") {
      return res.status(403).json({ status: false, message: "Anda bukan admin stan" });
    }

    // Cek stan pemilik
    const stan = await prisma.stan.findFirst({
      where: { id_user: user.id },
    });

    if (!stan) {
      return res.status(404).json({ status: false, message: "Stan tidak ditemukan" });
    }

    // Ambil semua diskon yang id_stan nya cocok dengan admin yang login
    const data = await prisma.diskon.findMany({
      where: {
        id_stan: stan.id,
      },
      include: {
        menu_diskon: {
          include: {
            menu: true,
          },
        },
      },
    });

    return res.status(200).json({
      status: true,
      message: "Data diskon berhasil diambil",
      data,
    });
  } catch (err) {
    return res.status(400).json({ status: false, message: `${err}` });
  }
};

// ============================================================
// 5. GET DISKON BY STAN (SISWA): Melihat diskon aktif di satu stan
// ============================================================
export const getDiskonByStan = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const now = dayjs(); // Ambil waktu saat ini

    const stan = await prisma.stan.findFirst({
      where: { id: Number(id) },
    });

    if (!stan) {
      res.status(200).json({
        status: false,
        message: "Stan tidak ditemukan",
      });
      return;
    }
    // Ambil diskon yang tanggalnya masih berlaku (lte: less than equal, gte: greater than equal)
    const activeDiskon = await prisma.diskon.findMany({
      where: {
        id_stan: Number(id),
        tanggal_awal: { lte: now.toDate() },// Tanggal mulai <= sekarang
        tanggal_akhir: { gte: now.toDate() },// Tanggal akhir >= sekarang
      },
      include: {
        menu_diskon: {
          include: { menu: true },
        },
      },
      orderBy: { tanggal_awal: "desc" },
    });

    res.status(200).json({
      status: "success",
      message: `Diskon dari kantin ${stan.nama_stan} berhasil ditampilkan.`,
      data: activeDiskon,
    });
    return;
  } catch (error) {
    console.log(error);
    res.status(400).json({
      status: error,
      message: `Terjadi sebuah kesalahan : ${error}.`,
    });
    return;
  }
};


export const hapusDiskon = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = (req as any).users;

    const stan = await prisma.stan.findFirst({
      where: { id_user: user.id },
    });

    const diskon = await prisma.diskon.findFirst({
      where: { id: Number(id), id_stan: stan?.id },
    });

    if (!diskon) {
      return res.status(404).json({
        status: false,
        message: "Diskon tidak ditemukan atau bukan milik stan ini",
      });
    }

    await prisma.diskon.delete({
      where: { id: Number(id) },
    });

    return res.status(200).json({
      status: true,
      message: "Diskon berhasil dihapus",
    });
  } catch (err) {
    return res.status(400).json({ status: false, message: `${err}` });
  }
};

// ============================================================
// 6. USE DISKON: MENERAPKAN DISKON KE MENU & POTONG HARGA
// ============================================================
export const useDiskon = async (req: Request, res: Response) => {
  try {
    let { id_diskon, id_menu } = req.body;
    const user = (req as any).users;

    // ------------------------------------
    // 🔥 NORMALISASI id_menu dari form-data
    // ------------------------------------
    let menuIds: number[] = [];

    if (!id_menu) {
      return res.status(400).json({
        status: false,
        message: "id_menu wajib diisi.",
      });
    }

    if (Array.isArray(id_menu)) {
      // form-data kirim banyak field: id_menu: 1, id_menu:2...
      menuIds = id_menu.map((v: any) => Number(v));
    } else if (typeof id_menu === "string") {
      // form-data kirim satu field: id_menu: "1,2,3"
      try {
        if (id_menu.includes(",")) {
          menuIds = id_menu.split(",").map((v) => Number(v.trim()));
        } else {
          // Bisa jadi "1"
          menuIds = [Number(id_menu)];
        }
      } catch {
        return res.status(400).json({
          status: false,
          message: "Format id_menu tidak valid.",
        });
      }
    } else {
      // single number
      menuIds = [Number(id_menu)];
    }

    // Validasi id menu
    if (menuIds.length === 0 || menuIds.some(isNaN)) {
      return res.status(400).json({
        status: false,
        message: "Format id_menu tidak valid.",
      });
    }

    // ------------------------------------
    // ✔ Ambil stan
    // ------------------------------------
    const stan = await prisma.stan.findFirst({
      where: { id_user: user.id },
    });

    if (!stan) {
      return res.status(200).json({
        status: false,
        message: "Stan tidak ditemukan.",
      });
    }

    // ------------------------------------
    // ✔ Cek diskon
    // ------------------------------------
    const findDiskon = await prisma.diskon.findFirst({
      where: {
        id: Number(id_diskon),
        id_stan: stan.id,
      },
    });

    if (!findDiskon) {
      return res.status(200).json({
        status: false,
        message: "Diskon tidak ditemukan atau bukan milik anda.",
      });
    }

    // ------------------------------------
    // ✔ Ambil menu milik stan
    // ------------------------------------
    const menus = await prisma.menu.findMany({
      where: {
        id: { in: menuIds },
        id_stan: stan.id,
      },
    });

    if (menus.length !== menuIds.length) {
      return res.status(200).json({
        status: false,
        message: "Beberapa menu tidak ditemukan atau bukan milik stan Anda.",
      });
    }

    // ------------------------------------
    // ✔ Cek menu yang sudah memakai diskon
    // ------------------------------------
    const existingAssignments = await prisma.menu_diskon.findMany({
      where: {
        id_diskon: Number(id_diskon),
        id_menu: { in: menuIds },
      },
    });

    const existingMenuIds = existingAssignments.map((m) => m.id_menu);

    const menusToAssign = menus.filter((m) => !existingMenuIds.includes(m.id));

    if (menusToAssign.length === 0) {
      return res.status(200).json({
        status: false,
        message: "Semua menu sudah memiliki diskon ini.",
      });
    }

    // ------------------------------------
    // ✔ Tambahkan ke relasi menu_diskon
    // ------------------------------------
    const newAssignments = await prisma.menu_diskon.createMany({
      data: menusToAssign.map((m) => ({
        id_diskon: Number(id_diskon),
        id_menu: m.id,
      })),
      skipDuplicates: true, // Jangan duplikat jika menu sudah pakai diskon ini
    });

    // ------------------------------------
    // ✔ Update harga menu setelah diskon
    // ------------------------------------
    for (const menu of menusToAssign) {
      const newHarga =
        Number(menu.harga) * (1 - findDiskon.persentase_diskon / 100);

      await prisma.menu.update({
        where: { id: menu.id },
        data: { harga: newHarga },
      });
    }

    return res.status(200).json({
      status: true,
      message: `Diskon berhasil diterapkan ke ${menusToAssign.length} menu.`,
      data: newAssignments,
    });

  } catch (error) {
    console.log(error);
    return res.status(400).json({
      status: false,
      message: `Terjadi sebuah kesalahan : ${error}`,
    });
  }
};

// ============================================================
// 7. OFF DISKON: MENCABUT DISKON & KEMBALIKAN HARGA NORMAL
// ============================================================

export const offDiskon = async (req: Request, res: Response) => {
  try {
    const { id_diskon, id_menu } = req.body;
    const user = (req as any).users;

    // Ubah ke array meskipun input-nya angka
    const menuIds = Array.isArray(id_menu) ? id_menu : [id_menu];

    if (menuIds.length === 0) {
      return res.status(200).json({
        status: false,
        message: "Harus ada setidaknya satu menu untuk dilepas diskonnya.",
      });
    }

    const stan = await prisma.stan.findFirst({
      where: { id_user: user.id },
    });
    
    //stannya di cek dulu klo ketemu lanjut klo ga ketemu muncul "stan tidak ditemukan"
    if (!stan) {
      return res.status(200).json({
        status: false,
        message: "Stan tidak ditemukan.",
      });
    }

    const findDiskon = await prisma.diskon.findFirst({
      where: {
        id: Number(id_diskon),
        id_stan: stan.id,
      },
    });

    if (!findDiskon) {
      return res.status(200).json({
        status: false,
        message: "Diskon tidak ditemukan atau bukan milik anda.",
      });
    }

    // Hapus relasi menu-diskon
    const deleteMenuDiskon = await prisma.menu_diskon.deleteMany({
      where: {
        id_diskon: Number(id_diskon),
        id_menu: { in: menuIds.map(Number) },
      },
    });

    // Ambil menu untuk kembalikan harga
    const menusToUpdate = await prisma.menu.findMany({
      where: {
        id: { in: menuIds.map(Number) },
      },
    });

    for (const menu of menusToUpdate) {
      const originalHarga =
        Number(menu.harga) / (1 - findDiskon.persentase_diskon / 100);

      await prisma.menu.update({
        where: { id: menu.id },
        data: { harga: originalHarga },
      });
    }

    return res.status(200).json({
      status: "success",
      message: `Diskon berhasil dilepas dari ${deleteMenuDiskon.count} menu.`,
      data: deleteMenuDiskon,
    });
  } catch (error) {
    console.log(error);
    return res.status(400).json({
      status: false,
      message: `Terjadi sebuah kesalahan : ${error}`,
    });
  }
};

