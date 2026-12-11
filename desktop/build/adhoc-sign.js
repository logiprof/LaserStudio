// Signature « ad hoc » de l'app Mac juste après l'assemblage.
// Sans compte développeur Apple, c'est ce qui évite le message « Laser Studio est endommagé »
// (surtout sur les Mac Apple Silicon M1/M2/M3/M4). Ne fait rien hors macOS.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin' || process.platform !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`  • signature ad hoc  ${app}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { stdio: 'inherit' });
};
