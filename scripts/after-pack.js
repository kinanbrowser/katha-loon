// electron-builder afterPack hook: embed icon + version info into KTHA LOON.exe without wine (pure-JS resedit).
const path = require('path'); const fs = require('fs');
exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit').then(m => m.default || m);
  const exe = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.exe`);
  const data = fs.readFileSync(exe);
  const exeFile = ResEdit.NtExecutable.from(data, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exeFile);
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.ico')));
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, iconFile.icons.map(i => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  const ver = ctx.packager.appInfo.version.split('.').map(Number);
  vi.setFileVersion(ver[0], ver[1], ver[2], 0, 1033); vi.setProductVersion(ver[0], ver[1], ver[2], 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: 'KTHA LOON', FileDescription: 'KTHA LOON — Advertising & Printing Shop Manager', CompanyName: 'KTHA LOON', LegalCopyright: 'KTHA LOON', OriginalFilename: 'KTHA LOON.exe', InternalName: 'KTHA LOON' });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exeFile);
  fs.writeFileSync(exe, Buffer.from(exeFile.generate()));
  console.log('  • afterPack: icon + version info embedded into', path.basename(exe));
};
