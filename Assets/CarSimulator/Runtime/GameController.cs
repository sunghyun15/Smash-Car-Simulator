using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.InputSystem;
namespace CarSimulator {
 public enum SessionState {Title,Driving,Paused,Staging,Countdown,Racing,Destroying,Returning,NameEntry}
 public enum ChallengeKind {TimeAttack,Destruction}
 [Serializable] public sealed class LocalRecord {public string name,date;public float time;public int score,destroyed;}
 [Serializable] public sealed class LocalRecords {public List<LocalRecord> rows=new List<LocalRecord>();}
 public sealed class GameController:MonoBehaviour {
  public static GameController Instance {get;private set;}
  public GameRules rules;
  public PlayerCar player;
  public WorldHud hud;
  public Transform freeDriveSpawn;
  public ChallengeStation timeAttack,destruction;
  public CheckpointGate[] checkpoints;
  public TrafficVehicle[] traffic;
  public WorldPickup[] pickups;
  public CarCameraRig cameraRig;
  public SourceMapData mapData;
  public SessionState State {get;private set;}=SessionState.Title;
  public int Score {get;private set;}
  public int Destroyed {get;private set;}
  public int Combo {get;private set;}
  public int Checkpoint {get;private set;}
  public float Elapsed {get;private set;}
  public float Remaining {get;private set;}
  public int Countdown {get;private set;}
  public string Message {get;private set;}="";
  public float Fade {get;private set;}
  public bool CityDestruction {get;private set;}
  public bool Muted {get;private set;}
  public float MasterVolume {get;private set;}
  const string MasterVolumePreference = "car-simulator.unity.master-volume.v1";
  public float IdleCountdown {get;private set;}=-1;
  public bool RaceRunning=>State==SessionState.Racing;
  public bool ChallengeActive=>activeStation!=null;
  public IReadOnlyList<LocalRecord> RaceRecords=>raceRecords.rows;
  public IReadOnlyList<LocalRecord> DestructionRecords=>destructionRecords.rows;
  public ChallengeStation activeStation;
  DestructibleProp[] props;
  Pedestrian[] pedestrians;
  LocalRecords raceRecords,destructionRecords;
  readonly HashSet<DestructibleProp> scored=new HashSet<DestructibleProp>();
  float lastInput,comboExpires,messageExpires;
  SessionState previousState;
  void Awake(){Instance=this;MasterVolume=Mathf.Clamp01(PlayerPrefs.GetFloat(MasterVolumePreference,1));ApplyMasterVolume();raceRecords=Load("car-simulator.unity.race.v1");destructionRecords=Load("car-simulator.unity.destruction.v1");props=FindObjectsByType<DestructibleProp>(FindObjectsInactive.Include,FindObjectsSortMode.None);pedestrians=FindObjectsByType<Pedestrian>(FindObjectsInactive.Include,FindObjectsSortMode.None);lastInput=Time.unscaledTime;Remaining=rules.destructionSeconds;}
  void Start(){LockCar(true);RefreshBoards();RefreshCheckpoints();hud.ShowState(State);}
  void Update(){var k=Keyboard.current;bool input=player.AnyDrivingInput||(k!=null&&k.anyKey.wasPressedThisFrame)||(Mouse.current!=null&&(Mouse.current.leftButton.isPressed||Mouse.current.rightButton.isPressed||Mouse.current.scroll.ReadValue()!=Vector2.zero));if(input)lastInput=Time.unscaledTime;
   if(State!=SessionState.Title){float idle=Time.unscaledTime-lastInput;IdleCountdown=idle>=rules.idleSeconds?Mathf.Ceil(rules.idleSeconds+rules.idleCountdownSeconds-idle):-1;if(idle>=rules.idleSeconds+rules.idleCountdownSeconds){ReturnToTitle();return;}}else IdleCountdown=-1;
   if(hud.HandleAudioSettingsInput(k)) return;
   if(k!=null&&!hud.EditingName){if(State==SessionState.Title&&(k.enterKey.wasPressedThisFrame||k.upArrowKey.wasPressedThisFrame||k.downArrowKey.wasPressedThisFrame||k.leftArrowKey.wasPressedThisFrame||k.rightArrowKey.wasPressedThisFrame))StartDriving();else if(k.escapeKey.wasPressedThisFrame||k.pKey.wasPressedThisFrame){if(State==SessionState.Paused)Resume();else if(State==SessionState.Driving||State==SessionState.Racing||State==SessionState.Destroying)Pause();}if(State==SessionState.Driving&&k.enterKey.wasPressedThisFrame){var nearest=ReadyStation();if(nearest)BeginChallenge(nearest);}if(k.backspaceKey.wasPressedThisFrame&&ChallengeActive)CancelChallenge();if(k.cKey.wasPressedThisFrame)cameraRig.Cycle();if(k.mKey.wasPressedThisFrame)ToggleMute();}
   if(State==SessionState.Racing){Elapsed+=Time.deltaTime;}if(State==SessionState.Destroying){Remaining=Mathf.Max(0,Remaining-Time.deltaTime);if(Remaining<=0)FinishChallenge();}if(Combo>0&&Time.time>=comboExpires)Combo=0;if(Time.unscaledTime>messageExpires)Message="";hud.Refresh();
  }
  public ChallengeStation ReadyStation(){if(State!=SessionState.Driving)return null;float a=timeAttack?Vector3.Distance(player.transform.position,timeAttack.startPoint.position):float.MaxValue,b=destruction?Vector3.Distance(player.transform.position,destruction.startPoint.position):float.MaxValue;if(Mathf.Min(a,b)>rules.startRadius)return null;return a<b?timeAttack:destruction;}
  public void StartDriving(){if(State!=SessionState.Title)return;Score=Destroyed=Combo=0;lastInput=Time.unscaledTime;State=SessionState.Driving;LockCar(false);hud.ShowState(State);}
  public void ToggleCityDestruction(){if(State==SessionState.Title){CityDestruction=!CityDestruction;hud.ShowState(State);}}
  public void ToggleMute()
  {
      Muted = !Muted;
      ApplyMasterVolume();
  }

  public void SetMasterVolume(float volume)
  {
      MasterVolume = Mathf.Clamp01(volume);
      Muted = false;
      ApplyMasterVolume();
      PlayerPrefs.SetFloat(MasterVolumePreference, MasterVolume);
  }

  void ApplyMasterVolume() => AudioListener.volume = Muted ? 0 : MasterVolume;
  public void Pause(){previousState=State;State=SessionState.Paused;Time.timeScale=0;hud.ShowState(State);}
  public void Resume(){Time.timeScale=1;State=previousState;lastInput=Time.unscaledTime;hud.ShowState(State);}
  public void ReturnToTitle(){StopAllCoroutines();Time.timeScale=1;Fade=0;activeStation=null;CityDestruction=false;ResetWorld();player.Teleport(freeDriveSpawn.position,freeDriveSpawn.rotation);LockCar(true);State=SessionState.Title;Score=Destroyed=Combo=Checkpoint=0;Elapsed=0;Remaining=rules.destructionSeconds;RefreshCheckpoints();hud.ShowState(State);}
  public void BeginChallenge(ChallengeStation station){if(State!=SessionState.Driving)return;activeStation=station;scored.Clear();StartCoroutine(StartRoutine());}
  IEnumerator FadeTo(float target,float seconds){float initial=Fade;for(float t=0;t<seconds;t+=Time.unscaledDeltaTime){Fade=Mathf.SmoothStep(initial,target,t/seconds);yield return null;}Fade=target;}
  IEnumerator StartRoutine(){State=SessionState.Staging;hud.ShowState(State);LockCar(true);yield return FadeTo(1,.45f);ResetWorld();CityDestruction=false;Score=Destroyed=Combo=Checkpoint=0;Elapsed=0;Remaining=rules.destructionSeconds;player.Teleport(activeStation.startPoint.position,activeStation.startPoint.rotation);SetChallengeEnvironment(true);RefreshCheckpoints();yield return new WaitForSecondsRealtime(.3f);yield return FadeTo(0,.6f);State=SessionState.Countdown;hud.ShowState(State);for(int i=Mathf.CeilToInt(rules.countdownSeconds);i>0;i--){Countdown=i;yield return new WaitForSecondsRealtime(1);}Countdown=0;State=activeStation.kind==ChallengeKind.TimeAttack?SessionState.Racing:SessionState.Destroying;RefreshCheckpoints();LockCar(false);Message=State==SessionState.Destroying?"최대한 많은 기물을 파괴하세요":"GO";messageExpires=Time.unscaledTime+4;hud.ShowState(State);}
  public void PassCheckpoint(CheckpointGate gate){if(State!=SessionState.Racing||gate.index!=Checkpoint)return;Checkpoint++;RefreshCheckpoints();player.Refill(8);EngineAudio.PlayCue(player.transform.position,750,.14f);if(Checkpoint>=checkpoints.Length)FinishChallenge();}
  public void FinishChallenge(){if(State!=SessionState.Racing&&State!=SessionState.Destroying)return;StartCoroutine(FinishRoutine());}
  IEnumerator FinishRoutine(){State=SessionState.Returning;LockCar(true);hud.ShowState(State);EngineAudio.PlayCue(player.transform.position,950,.4f);yield return FadeTo(1,.45f);player.Teleport(activeStation.startPoint.position,activeStation.startPoint.rotation);yield return new WaitForSecondsRealtime(.3f);yield return FadeTo(0,.6f);State=SessionState.NameEntry;hud.ShowState(State);}
  public void SaveRecord(string value){if(State!=SessionState.NameEntry)return;string name=new string((value??"").Where(c=>!char.IsControl(c)).Take(16).ToArray()).Trim();if(name.Length==0)name="PLAYER";var record=new LocalRecord{name=name,time=Elapsed,score=Score,destroyed=Destroyed,date=DateTime.UtcNow.ToString("O")};var records=activeStation.kind==ChallengeKind.TimeAttack?raceRecords:destructionRecords;records.rows.Add(record);records.rows=activeStation.kind==ChallengeKind.TimeAttack?records.rows.OrderBy(r=>r.time).Take(10).ToList():records.rows.OrderByDescending(r=>r.score).ThenByDescending(r=>r.destroyed).Take(10).ToList();PlayerPrefs.SetString(activeStation.kind==ChallengeKind.TimeAttack?"car-simulator.unity.race.v1":"car-simulator.unity.destruction.v1",JsonUtility.ToJson(records));PlayerPrefs.Save();RefreshBoards();CancelChallenge();}
  public void CancelChallenge(){StopAllCoroutines();Time.timeScale=1;Fade=0;activeStation=null;SetChallengeEnvironment(false);Elapsed=0;Remaining=rules.destructionSeconds;Checkpoint=0;State=SessionState.Driving;LockCar(false);RefreshCheckpoints();hud.ShowState(State);lastInput=Time.unscaledTime;}
  public bool Award(DestructibleProp prop){if(State!=SessionState.Driving&&State!=SessionState.Racing&&State!=SessionState.Destroying)return false;if(ChallengeActive&&!scored.Add(prop))return false;if(State==SessionState.Racing)return true;bool natural=prop.definition.natural;if(!natural){Combo=Mathf.Min(rules.maximumCombo,Combo+1);comboExpires=Time.time+rules.comboSeconds;}int gain=Mathf.RoundToInt(prop.definition.points*rules.scoreMultiplier*(natural?1:Mathf.Max(1,Combo)));Score+=gain;Destroyed++;Message="+"+gain.ToString("N0");messageExpires=Time.unscaledTime+1;return true;}
  void LockCar(bool locked){player.ControlsLocked=locked;if(locked&&!player.body.isKinematic){player.body.linearVelocity=Vector3.zero;player.body.angularVelocity=Vector3.zero;}player.body.isKinematic=locked;}
  void SetChallengeEnvironment(bool active){foreach(var car in traffic)if(car)car.gameObject.SetActive(!active);foreach(var pickup in pickups)if(pickup)pickup.gameObject.SetActive(active?pickup.raceOnly&&activeStation.kind==ChallengeKind.TimeAttack:!pickup.raceOnly);}
  void ResetWorld(){foreach(var prop in props)if(prop)prop.ResetProp();foreach(var walker in pedestrians)if(walker)walker.ResetWalker();foreach(var car in traffic)if(car)car.ResetVehicle();SetChallengeEnvironment(false);scored.Clear();}
  void RefreshBoards(){if(timeAttack&&timeAttack.scoreBoard)timeAttack.scoreBoard.SetRecords(raceRecords.rows,ChallengeKind.TimeAttack);if(destruction&&destruction.scoreBoard)destruction.scoreBoard.SetRecords(destructionRecords.rows,ChallengeKind.Destruction);}
  void RefreshCheckpoints(){foreach(var gate in checkpoints)if(gate)gate.SetHighlighted(RaceRunning&&gate.index==Checkpoint);}
  static LocalRecords Load(string key){try{return JsonUtility.FromJson<LocalRecords>(PlayerPrefs.GetString(key,"{}"))??new LocalRecords();}catch{return new LocalRecords();}}
 }
}

