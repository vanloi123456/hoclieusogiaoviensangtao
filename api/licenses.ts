import { handleLicenseApiRequest } from './_lib/licenseEngine.ts';

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  try {
    return await handleLicenseApiRequest(req, res);
  } catch (err: unknown) {
    console.error('Vercel /api/licenses error:', err);
    return res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi xử lý yêu cầu bản quyền ứng dụng.',
    });
  }
}
