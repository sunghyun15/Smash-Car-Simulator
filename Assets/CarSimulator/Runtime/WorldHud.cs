using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UI;

namespace CarSimulator
{
    public sealed class WorldHud : MonoBehaviour
    {
        public GameController game;
        public GameObject title, driving, paused, namePrompt;
        public Text speed, challenge, center, score, demolitionLabel, result;
        public Image booster, blackout;
        public InputField nameInput;
        public CityMinimap minimap;
        Font koreanFont;
        TitleAudioSettings audioSettings;
        Color boosterReadyColor;
        static readonly Color boosterRechargingColor = new Color(.56f, .62f, .67f);
        public bool EditingName => namePrompt.activeSelf;

        void Awake()
        {
            var settingsPrefab = Resources.Load<TitleAudioSettings>("UI/TitleAudioSettings");
            if (settingsPrefab)
            {
                audioSettings = Instantiate(settingsPrefab, title.transform, false);
                audioSettings.Initialize(game);
            }
            boosterReadyColor = booster.color;
            koreanFont = Font.CreateDynamicFontFromOSFont(new[] { "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR", "Arial" }, 40);
            if (koreanFont)
                foreach (var text in GetComponentsInChildren<Text>(true)) text.font = koreanFont;
        }

        public bool HandleAudioSettingsInput(Keyboard keyboard)
        {
            if (!audioSettings || !audioSettings.OwnsInput) return false;
            if (keyboard != null && keyboard.escapeKey.wasPressedThisFrame) audioSettings.Close();
            return true;
        }

        public void ShowState(SessionState state)
        {
            title.SetActive(state == SessionState.Title);
            driving.SetActive(state != SessionState.Title);
            paused.SetActive(state == SessionState.Paused);
            namePrompt.SetActive(state == SessionState.NameEntry);
            demolitionLabel.text = game.CityDestruction ? "도시 파괴  ON" : "도시 파괴  OFF";
            if (state == SessionState.NameEntry)
            {
                result.text = game.activeStation.kind == ChallengeKind.TimeAttack ? FormatTime(game.Elapsed) : $"{game.Score:N0} 점 · {game.Destroyed}개 파괴";
                nameInput.text = "";
                nameInput.ActivateInputField();
            }
        }

        public void Refresh()
        {
            speed.text = $"{game.player.SpeedKmh:0}";
            booster.fillAmount = game.player.Booster / Mathf.Max(.1f, game.player.tuning.boosterCapacity);
            booster.color = game.player.BoosterRecharging ? boosterRechargingColor : boosterReadyColor;
            score.text = game.State == SessionState.Driving && game.Score > 0 ? $"{game.Score:N0} 점" : "";
            challenge.text = game.State switch
            {
                SessionState.Racing => $"{FormatTime(game.Elapsed)}\n{Mathf.Min(game.Checkpoint + 1, game.checkpoints.Length)} / {game.checkpoints.Length}  체크포인트",
                SessionState.Destroying => $"{Mathf.CeilToInt(game.Remaining)}초\n{game.Score:N0} 점   ·   {game.Destroyed}개",
                _ => ""
            };
            center.text = game.IdleCountdown >= 0 ? $"타이틀 복귀   {game.IdleCountdown:0}"
                : game.Countdown > 0 && game.State == SessionState.Countdown ? game.Countdown.ToString()
                : (game.State is SessionState.Driving or SessionState.Racing or SessionState.Destroying) && game.player.IsRecovering ? "차량 복구 중"
                : game.Message;
            blackout.color = new Color(0, 0, 0, game.Fade);
            blackout.raycastTarget = game.Fade > .01f;
            minimap.SetPlayer(game.player.transform.position, game.player.transform.eulerAngles.y, game.RaceRunning);
        }

        public void Save() => game.SaveRecord(nameInput.text);
        public void SubmitName(string name)
        {
            var keyboard = Keyboard.current;
            if (keyboard != null && (keyboard.enterKey.wasPressedThisFrame || keyboard.numpadEnterKey.wasPressedThisFrame))
                game.SaveRecord(name);
        }
        public static string FormatTime(float seconds) => $"{Mathf.FloorToInt(seconds / 60):00}:{seconds % 60:00.00}";
    }
}
