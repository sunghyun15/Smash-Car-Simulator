using UnityEngine;
namespace CarSimulator {
 [CreateAssetMenu(menuName="Car Simulator/Vehicle tuning")]
 public sealed class VehicleTuning:ScriptableObject {
  [Header("주행 · metres / seconds / degrees")]
  [Min(1)] public float mass=820;
  [Min(1)] public float maximumSpeedKmh=144;
  [Min(1)] public float boosterMaximumSpeedKmh=182;
  [Min(0)] public float acceleration=18;
  [Min(0)] public float boosterAcceleration=25;
  [Min(0)] public float reverseMaximumSpeedKmh=34;
  [Min(0)] public float braking=20;
  [Range(0,8)] public float rollingResistance=.6f;
  [Header("핸들링 · 드리프트")]
  [Range(1,8)] public float turnRate=2.4f;
  [Range(.1f,20)] public float normalGrip=9;
  [Range(.1f,10)] public float driftingGrip=1.4f;
  [Range(0,1)] public float brakeGripLoss=.85f;
  [Min(0)] public float driftDeceleration=2.6f;
  [Range(.1f,2)] public float landingGripRecovery=.7f;
  [Header("점프 · 서스펜션")]
  public Vector3 chassisSize=new Vector3(1.2032f,.4736f,2.3808f);
  [Min(.1f)] public float wheelRadius=.3776f;
  [Min(.05f)] public float suspensionTravel=.25f;
  [Min(0)] public float suspensionSpring=90;
  [Min(0)] public float suspensionDamper=9;
  [Min(0)] public float jumpVelocity=7;
  [Min(0)] public float uprightStrength=15;
  [Header("보도블록 · 차체 안정화")]
  [Range(0,.25f)] public float curbChassisClearance=.12f;
  [Range(0,.45f)] public float curbBlendHeight=.32f;
  [Min(.1f)] public float curbClimbRate=1.15f;
  [Min(0)] public float tiltDamping=3.2f;
  [Header("경사로 차체 보호")]
  [Min(0)] public float rampAssistMinSpeedKmh=22;
  [Range(.03f,.6f)] public float rampAssistMinGrade=.075f;
  [Range(4,28)] public float rampMaximumRiseSpeed=19;
  [Header("전복 · 끼임 복구")]
  [Range(2,7)] public float recoveryHopSpeed=4.75f;
  [Range(.5f,5)] public float recoveryPushSpeed=2.35f;
  [Tooltip("뒤집힌 차가 지면 가까이에서 멈춰 있어야 하는 시간입니다.")]
  [Range(.25f,3)] public float recoveryOverturnedSeconds=1.15f;
  [Tooltip("가속 중 장애물에 막혀 움직이지 않아야 하는 시간입니다.")]
  [Range(.25f,3)] public float recoveryStallSeconds=.70f;
  [Range(.6f,4)] public float recoveryCooldown=1.2f;
  [Header("부스터")]
  [Min(1)] public float boosterCapacity=110;
  [Min(0)] public float boosterDrainPerSecond=25;
  [Min(0)] public float boosterRefillPerSecond=12;
  [Header("외형 교체")]
  [Tooltip("외형만 바꿉니다. 차량의 Rigidbody·조작·충돌 설정은 유지됩니다.")]
  public GameObject visualOverride;
  public Vector3 visualOffset;
  public Vector3 visualEulerAngles;
  public Vector3 visualScale=Vector3.one;
 }
}
