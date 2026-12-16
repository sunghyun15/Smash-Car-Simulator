using UnityEngine;
namespace CarSimulator {
 [CreateAssetMenu(menuName="Car Simulator/Prop definition")]
 public sealed class PropDefinition:ScriptableObject {
  public string kind;
  [Min(0)] public int points=100;
  [Min(1)] public float mass=20;
  [Min(0)] public float minimumImpactKmh=24;
  public bool physicsToy;
  public bool explosive;
  public bool natural;
  public bool building;
  public bool indestructible;
  [Min(1)] public int maximumFragments=10;
  [Min(0)] public float explosionRadius=8.5f;
  [Min(0)] public float explosionStrength=20;
  [Header("외형 교체")]
  public GameObject visualOverride;
  public Vector3 visualOffset;
  public Vector3 visualEulerAngles;
  public Vector3 visualScale=Vector3.one;
 }
}

