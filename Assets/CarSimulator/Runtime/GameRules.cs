using UnityEngine;
namespace CarSimulator {
 [CreateAssetMenu(menuName="Car Simulator/Game rules and palette")]
 public sealed class GameRules:ScriptableObject {
  [Header("미션")]
  [Min(1)] public float destructionSeconds=60;
  [Min(1)] public float countdownSeconds=3;
  [Min(1)] public float startRadius=10;
  [Min(0)] public float raceBoosterRefill=35;
  [Min(0)] public float scoreMultiplier=1.2f;
  [Range(1,20)] public int maximumCombo=10;
  [Min(.1f)] public float comboSeconds=3.8f;
  [Header("무조작 복귀")]
  public float idleSeconds=30;
  public float idleCountdownSeconds=10;
  [Header("황혼 ↔ 밤")]
  [Min(30)] public float twilightCycleSeconds=420;
  public Color duskSky=new Color(.72f,.57f,.59f);
  public Color nightSky=new Color(.10f,.17f,.27f);
  public Color duskSun=new Color(1,.79f,.60f);
  public Color nightSun=new Color(.57f,.71f,1);
  public Color shadow=new Color(.28f,.36f,.46f);
  public Color vegetation=new Color(.46f,.61f,.53f);
  public Color cream=new Color(.90f,.83f,.68f);
  public Color accent=new Color(.94f,.76f,.48f);
  public Color player=new Color(1,.35f,.21f);
  public Color uiWhite=new Color(.95f,.97f,.94f);
  [Range(0,2)] public float bloomIntensity=.25f;
  [Range(0,.04f)] public float fogDensity=.0025f;
 }
}
