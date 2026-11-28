// Both worlds draw and collide with this stairway in passage coordinates.
const ruinsPassage = {
 townX:17, townZ:-13, archZ:16.15, start:-1.8,
 half:1.80, run:.70, steps:24, drop:2.975, railWidth:.28, playerRadius:.31
};
ruinsPassage.end = ruinsPassage.start + ruinsPassage.run * ruinsPassage.steps;
ruinsPassage.rise = ruinsPassage.drop / (ruinsPassage.steps - 1);
ruinsPassage.walkHalf = ruinsPassage.half - ruinsPassage.playerRadius;
const ruinsTownVisibleEnd = ruinsPassage.start + ruinsPassage.run * 7;
const ruinsPassagePieces = [];
const ruinsRailX = ruinsPassage.half + ruinsPassage.railWidth / 2;
for (let i = 0; i < ruinsPassage.steps; i++) {
 const top = -i * ruinsPassage.rise;
 const depth = ruinsPassage.start + (i + .5) * ruinsPassage.run;
 const color = i < 4 ? (i % 2 ? 'stone' : 'pillar') : (i % 2 ? 'wall' : 'stone');
 ruinsPassagePieces.push([0,top-.36,depth,ruinsPassage.half*2,.36,ruinsPassage.run+.008,color]);
 const wallHeight = .44 + .72 * ruinsSmoothstep(.05,3,depth) * (1-ruinsSmoothstep(5,ruinsPassage.end,depth));
 for (const side of [-1,1]) {
  ruinsPassagePieces.push([side*ruinsRailX,top-.22,depth,ruinsPassage.railWidth,wallHeight+.22,ruinsPassage.run+.012,'wallDark']);
 }
 if (i % 5 === 3) {
  const lampX = (i % 10 === 3 ? -1 : 1) * ruinsRailX;
  ruinsPassagePieces.push([lampX,top+wallHeight-.04,depth,.33,.10,.32,'metal'],
   [lampX,top+wallHeight+.06,depth,.16,.21,.17,i < 10 ? 'gold' : 'light']);
 }
}
const ruinsPostX = ruinsPassage.half + .185;
for (const side of [-1,1]) {
 for (let i = 0; i < 5; i++) {
  ruinsPassagePieces.push([side*ruinsPostX,-.52+i*.50,.03,.37,.49,.50,i%2?'stone':'pillar']);
 }
}
ruinsPassagePieces.push(
 [0,1.97,.03,2*ruinsPostX+.42,.40,.49,'pillarLight'],
 [.17,2.36,.03,.62,.22,.49,'stone'],
 [-ruinsPassage.half+.11,1.98,-.25,.27,.09,.07,'wallDark'],
 [.16,2.11,-.24,.27,.13,.09,'gold']
);

// Reposition an old save intersecting a new rail without losing its depth along the passage.
function ruinsRestoreX(x,z,town) {
 const local = ruinsWalkDepth(x,z,town);
 const radius = ruinsPassage.playerRadius, outer = ruinsPassage.half + ruinsPassage.railWidth;
 if (local.depth <= ruinsPassage.start-radius || local.depth >= ruinsPassage.end+radius) return x;
 const edge = Math.abs(local.x);
 if (edge < ruinsPassage.walkHalf || edge > outer+radius) return x;
 const side = Math.sign(local.x), center = town ? ruinsPassage.townX : 0;
 const outside = center + side*(outer+radius+.02);
 if (edge > ruinsRailX && (!town || outside <= 18.5)) return outside;
 return center + side*(ruinsPassage.walkHalf-.02);
}
