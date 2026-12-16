using UnityEngine;
namespace CarSimulator {
 public sealed class ChallengeStation:MonoBehaviour {
  public ChallengeKind kind;
  public Transform startPoint;
  public ScoreBoard scoreBoard;
  public Transform enterPrompt;
  public Transform boardVisual;
  void LateUpdate(){var game=GameController.Instance;if(!game)return;bool ready=game.ReadyStation()==this;if(enterPrompt){enterPrompt.gameObject.SetActive(ready);if(ready){enterPrompt.rotation=Quaternion.LookRotation(enterPrompt.position-Camera.main.transform.position,Vector3.up);var p=enterPrompt.localPosition;p.y=2.2f+Mathf.Sin(Time.unscaledTime*2)*.05f;enterPrompt.localPosition=p;}}}
  void OnDrawGizmosSelected(){if(!startPoint)return;Gizmos.color=kind==ChallengeKind.TimeAttack?Color.cyan:new Color(1,.75f,.3f);Gizmos.DrawWireSphere(startPoint.position,GameController.Instance?GameController.Instance.rules.startRadius:10);Gizmos.DrawLine(startPoint.position,startPoint.position+startPoint.forward*5);}
 }
}
