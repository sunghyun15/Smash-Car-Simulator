using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace CarSimulator
{
    public sealed class TitleAudioSettings : MonoBehaviour
    {
        [SerializeField] Button settingsButton;
        [SerializeField] GameObject panel;
        [SerializeField] Slider volume;
        [SerializeField] Text percentage;
        [SerializeField] Button closeButton;

        GameController game;
        int closedFrame = -1;

        public bool OwnsInput => panel.activeSelf || Time.frameCount == closedFrame;

        public void Initialize(GameController controller)
        {
            game = controller;
            settingsButton.onClick.AddListener(Open);
            closeButton.onClick.AddListener(Close);
            volume.onValueChanged.AddListener(SetVolume);
            panel.SetActive(false);
        }

        void Open()
        {
            int percent = Mathf.RoundToInt(game.MasterVolume * 100);
            volume.SetValueWithoutNotify(percent);
            percentage.text = $"{percent}%";
            panel.SetActive(true);
            if (EventSystem.current)
                EventSystem.current.SetSelectedGameObject(volume.gameObject);
        }

        public void Close()
        {
            if (!panel.activeSelf) return;
            closedFrame = Time.frameCount;
            panel.SetActive(false);
            PlayerPrefs.Save();
            if (EventSystem.current)
                EventSystem.current.SetSelectedGameObject(null);
        }

        void SetVolume(float percent)
        {
            game.SetMasterVolume(percent / 100);
            percentage.text = $"{Mathf.RoundToInt(percent)}%";
        }
    }
}
