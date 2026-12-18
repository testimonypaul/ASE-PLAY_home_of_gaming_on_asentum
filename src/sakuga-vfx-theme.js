// ASE-PLAY theme adapter for the MIT-licensed Sakuga VFX controls.
// Keep the controls' motion language while recolouring the drawn effects for the platform.
const fx = window.SakugaFX;
if (fx?.version >= 2) {
  const palette = {
    fill: '#071523',
    shade: '#0b4b6b',
    shadeDeep: '#07364f',
    line: '#05cfff',
    accent: '#00dfff',
    ink: '#061522',
    sfx: ['#061522', '#d9fbff'],
  };
  const applyAsePlayPalette = () => Object.assign(fx.P, palette);
  const originalApplyTune = fx.applyTune?.bind(fx);
  if (originalApplyTune) {
    fx.applyTune = (...args) => {
      originalApplyTune(...args);
      applyAsePlayPalette();
    };
  }
  fx.tune.accent = palette.accent;
  applyAsePlayPalette();
}
